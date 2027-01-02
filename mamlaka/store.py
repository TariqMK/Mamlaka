"""Project files and settings on disk. Nothing here is ever overwritten or deleted for good."""
import json
import os
import re
import sys
import tempfile
import threading
import time
from datetime import date
from pathlib import Path

from send2trash import send2trash

SUFFIX = ".mamlaka"
UNTITLED = "Untitled map"
# Names that Windows keeps for devices.
RESERVED = {"con", "prn", "aux", "nul", *(f"{n}{i}" for n in ("com", "lpt") for i in range(1, 10))}
BROKEN = re.compile(r"\.broken-\d{4}-\d\d-\d\d( \d+)?$")


def data_folder():
    """The folder for all user data: next to the app, or in the project root when run from source."""
    if not getattr(sys, "frozen", False):
        return Path(__file__).resolve().parent.parent / "Mamlaka-data"
    program = Path(sys.executable).resolve()
    bundle = next((p for p in program.parents if p.suffix == ".app"), None)
    return (bundle or program).parent / "Mamlaka-data"


def write_safely(path, data):
    """Write a temporary file first, so a failure never damages an existing file."""
    path = Path(path)
    handle, temporary = tempfile.mkstemp(dir=path.parent, prefix=".saving-")
    try:
        with os.fdopen(handle, "wb") as file:
            file.write(data)
            file.flush()
            os.fsync(file.fileno())
        put_in_place(temporary, path)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise


def put_in_place(temporary, path):
    """Give a complete temporary file its real name."""
    # mkstemp makes private files. Use the permissions that a normal new file gets.
    mask = os.umask(0)
    os.umask(mask)
    os.chmod(temporary, 0o666 & ~mask)
    for wait in (0.05, 0.2, None):
        try:
            os.replace(temporary, path)
            break
        except PermissionError:
            # On Windows, a virus scanner can hold the file for a moment.
            if wait is None or sys.platform != "win32":
                raise
            time.sleep(wait)


def file_stem(title):
    """A file name from a title, safe on Windows, macOS and Linux."""
    stem = re.sub(r'[<>:"/\\|?*\x00-\x1f\x7f]+', "-", title).strip(" .")
    stem = stem.encode("utf-8")[:180].decode("utf-8", "ignore").strip(" .")
    if stem.split(".")[0].lower() in RESERVED or BROKEN.search(stem):
        stem = f"{stem}_"
    return stem or UNTITLED


def stamp(path):
    """Changes whenever the file changes. Text, because JavaScript numbers are too small for it."""
    info = path.stat()
    return f"{info.st_mtime_ns}-{info.st_size}"


class Store:
    def __init__(self, folder):
        self.folder = Path(folder)
        self.projects = self.folder / "Projects"
        self.settings_file = self.folder / "settings.json"
        self._lock = threading.RLock()
        self._trashed = None

    def prepare(self):
        """Make the folders and prove that they can be written to. Raises OSError if not."""
        self.projects.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryFile(dir=self.projects):
            pass

    def _path(self, name):
        if not isinstance(name, str) or Path(name).name != name or "\\" in name or not name.endswith(SUFFIX):
            raise ValueError("This is not a project name.")
        return self.projects / name

    def _free_path(self, title, own=None):
        """A path for this title that no other file uses. `own` is the project's current file."""
        stem = file_stem(title)
        for number in range(1, 10000):
            path = self.projects / f"{stem}{f' {number}' if number > 1 else ''}{SUFFIX}"
            if not path.exists() or (own and own.exists() and path.samefile(own)):
                return path
        raise OSError("Too many projects have this name.")

    # ------------------------------------------------------------ projects

    def list(self):
        """Every project, newest first. Only the start of each file is read."""
        found = []
        for path in self.projects.glob(f"*{SUFFIX}"):
            if path.name.startswith(".") or BROKEN.search(path.stem):
                continue
            try:
                with path.open("rb") as file:
                    start = file.read(4096).decode("utf-8-sig", "replace")
                modified = path.stat().st_mtime
            except OSError:
                continue
            match = re.search(r'"title":\s*("(?:[^"\\]|\\.)*")', start)
            try:
                title = json.loads(match.group(1)) if match else path.stem
            except ValueError:
                title = path.stem
            found.append({"file": path.name, "title": title, "modified": round(modified * 1000)})
        return sorted(found, key=lambda p: -p["modified"])

    def read(self, name):
        path = self._path(name)
        with self._lock:
            mark = stamp(path)
            return {"file": name, "text": path.read_bytes().decode("utf-8-sig", "replace"), "stamp": mark}

    def save(self, name, title, text, mark):
        """
        Save a project and keep its file name in step with its title. Returns the file and its stamp.
        If another program or window changed the file, save to a new file and leave that one alone.
        """
        data = text.encode("utf-8")
        with self._lock:
            path = self._path(name) if name else None
            separate = bool(path and path.exists() and stamp(path) != mark)
            if not path or separate:
                path = self._free_path(title)
            write_safely(path, data)
            if not re.fullmatch(rf"{re.escape(file_stem(title))}( \d+)?", path.stem):
                target = self._free_path(title, own=path)
                os.rename(path, target)
                path = target
            return {"file": path.name, "stamp": stamp(path), "separate": separate}

    def duplicate(self, name):
        with self._lock:
            data = json.loads(self._path(name).read_bytes().decode("utf-8-sig"))
            data["title"] = f"{data['title']} copy"
            path = self._free_path(data["title"])
            write_safely(path, json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
            return path.name

    def trash(self, name):
        """Move a project to the Trash or Recycle Bin. The bytes stay in memory for undo."""
        path = self._path(name)
        with self._lock:
            kept = (path, path.read_bytes(), path.stat())
            send2trash(str(path))
            self._trashed = kept

    def undo_trash(self):
        """Put the last deleted project back: same name and bytes. Never replaces a newer file."""
        with self._lock:
            if not self._trashed:
                raise FileNotFoundError("There is no deleted project to put back.")
            path, data, info = self._trashed
            if path.exists():
                raise FileExistsError(f"A new project uses the name {path.stem}. The deleted one is still in the {trash_name()}.")
            write_safely(path, data)
            os.utime(path, ns=(info.st_atime_ns, info.st_mtime_ns))
            self._trashed = None
            return path.name

    def keep_broken(self, path):
        """Copy a file that cannot be read, beside the original. The original is not changed."""
        path, data = Path(path), Path(path).read_bytes()
        for number in range(1, 1000):
            name = f"{path.stem}.broken-{date.today()}{f' {number}' if number > 1 else ''}{path.suffix}"
            copy = path.with_name(name)
            if not copy.exists():
                write_safely(copy, data)
                return copy.name
            if copy.read_bytes() == data:
                return copy.name
        raise OSError("Too many copies of this file.")

    # ------------------------------------------------------------ settings

    def read_settings(self):
        """Returns the settings and the name of the copy that was made if the file was broken."""
        try:
            settings = json.loads(self.settings_file.read_bytes().decode("utf-8-sig"))
            if isinstance(settings, dict):
                return settings, None
        except FileNotFoundError:
            return {}, None
        except ValueError:
            pass
        return {}, self.keep_broken(self.settings_file)

    def write_settings(self, settings):
        with self._lock:
            write_safely(self.settings_file, json.dumps(settings, indent=1, ensure_ascii=False).encode("utf-8"))


def trash_name():
    return "Recycle Bin" if sys.platform == "win32" else "Trash"
