"""The log file: Mamlaka-data/Mamlaka.log. Always on, trims itself, and never leaves this computer."""
import atexit
import faulthandler
import locale
import logging
import platform
import re
import sys
import threading
from datetime import datetime
from importlib import metadata
from pathlib import Path

from mamlaka.system import os_name

MAX_BYTES, KEEP_BYTES = 1_000_000, 500_000
TRIMMED = b"--- older entries removed ---\n"
ENDED = "Session ended"

log = logging.getLogger("mamlaka.app")


def hide_home(text, home=None):
    """Show the home folder as ~, so that the name of the user is not in the log."""
    parts = [re.escape(p) for p in re.split(r"[\\/]+", str(home or Path.home())) if p]
    if not parts:
        return text
    windows = ":" in parts[0]
    start = "" if windows else "/"
    return re.sub(start + r"[\\/]+".join(parts) + r"(?![\w-])", "~", text, flags=re.I if windows else 0)


class LineFormatter(logging.Formatter):
    def formatTime(self, record, datefmt=None):
        now = datetime.fromtimestamp(record.created).astimezone()
        offset = now.strftime("%z")
        return f"{now:%Y-%m-%d %H:%M:%S}.{int(record.msecs):03d} {offset[:3]}:{offset[3:5]}"

    def format(self, record):
        record.area = record.name.rsplit(".", 1)[-1]
        return hide_home(super().format(record))


class LogFile(logging.Handler):
    """One file that drops its oldest lines. Lines wait in memory until a folder can be used."""

    def __init__(self, max_bytes=MAX_BYTES, keep_bytes=KEEP_BYTES):
        super().__init__()
        self.max_bytes, self.keep_bytes = max_bytes, keep_bytes
        self.path = self._file = None
        self._waiting = []
        self.setFormatter(LineFormatter("%(asctime)s %(levelname)-7s [%(area)s] %(message)s"))

    def use(self, folder):
        """Write in this folder from now on. Returns False if that is not possible."""
        path = Path(folder) / "Mamlaka.log"
        with self.lock:
            if self._file and path == self.path and path.exists():
                return True
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                unfinished = self._clean(path)
                file = path.open("ab", buffering=0)
            except OSError:
                self.path = self.path or path
                return False
            old, self._file, self.path = self._file, file, path
            file.write(("\n" + "=" * 72 + "\n").encode())
            if unfinished:
                self.handle(log.makeRecord(log.name, logging.WARNING, __file__, 0, "The previous session did not close normally, or is still open.", (), None))
            waiting, self._waiting = self._waiting, []
            for line in waiting:
                file.write(line)
            try:
                faulthandler.enable(file=file)
            except (OSError, ValueError, RuntimeError):
                pass
            if old:
                old.close()
            return True

    def _clean(self, path):
        """Trim the file. A hard crash writes full paths, so hide them now. True if the last session did not end."""
        if not path.exists():
            return False
        before = path.read_bytes()
        data = self._newest(hide_home(before.decode("utf-8", "replace")).encode("utf-8"))
        if data != before:
            path.write_bytes(data)
        return bool(data.strip()) and not data.rstrip().endswith(ENDED.encode())

    def _newest(self, data):
        if len(data) <= self.max_bytes:
            return data
        tail = data[-self.keep_bytes:]
        return TRIMMED + tail[tail.find(b"\n") + 1:]

    def emit(self, record):
        try:
            line = (self.format(record) + "\n").encode("utf-8", "replace")
            if not self._file:
                self._waiting = [*self._waiting[-999:], line]
                return
            self._file.write(line)
            if self.path.stat().st_size > self.max_bytes:
                # The same file is cut, so the open handles stay valid.
                self.path.write_bytes(self._newest(self.path.read_bytes()))
        except Exception:  # A problem with the log must never stop the app.
            pass

    def close(self):
        with self.lock:
            if self._file:
                faulthandler.disable()
                self._file.close()
                self._file = None
        super().close()


handler = None


def start(folder, version):
    """Begin the log before anything else, so that it also has the problems of the start."""
    global handler
    handler = LogFile()
    root = logging.getLogger()
    root.addHandler(handler)
    root.setLevel(logging.INFO)
    logging.captureWarnings(True)
    sys.excepthook = lambda *error: log.critical("An error stopped the app", exc_info=error)
    sys.unraisablehook = lambda e: log.error("An error was ignored", exc_info=(e.exc_type, e.exc_value, e.exc_traceback))
    threading.excepthook = lambda e: None if e.exc_type is SystemExit else log.error("An error stopped the thread %s", e.thread and e.thread.name, exc_info=(e.exc_type, e.exc_value, e.exc_traceback))
    atexit.register(end)
    handler.use(folder)
    for line in header(folder, version):
        log.info(line)


def header(folder, version):
    kind = "development build" if version.endswith("-dev") else "branch build" if "-" in version else "release"
    try:
        web = metadata.version("pywebview")
    except metadata.PackageNotFoundError:
        web = "unknown"
    return [
        f"Mamlaka {version} ({kind}, {'built app' if getattr(sys, 'frozen', False) else 'run from source'})",
        f"{os_name()}, {platform.machine()}. Python {platform.python_version()}, pywebview {web}",
        f"Language {locale.getlocale()[0]}. Data folder: {folder}",
    ]


def end():
    """Write the last line, once."""
    global handler
    if handler:
        log.info(ENDED)
        logging.getLogger().removeHandler(handler)
        handler.close()
        handler = None
