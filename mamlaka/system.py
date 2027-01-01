"""What differs between macOS, Windows and Linux: names, the file manager and the browser."""
import os
import platform
import subprocess
import sys
import webbrowser
from pathlib import Path
from urllib.parse import urlencode

REPOSITORY = "TariqMK/Mamlaka"


def os_name():
    """The system and its version in words, for example "Ubuntu 24.04"."""
    if sys.platform == "darwin":
        return f"macOS {platform.mac_ver()[0]}"
    if sys.platform == "win32":
        # Windows 11 still calls itself version 10. Only the build number shows the difference.
        return f"Windows {11 if sys.getwindowsversion().build >= 22000 else platform.release()}"
    try:
        lines = Path("/etc/os-release").read_text(encoding="utf-8").splitlines()
        info = {k: v.strip("\"'") for k, _, v in (line.partition("=") for line in lines)}
        return f"{info['NAME']} {info.get('VERSION_ID', '')}".strip()
    except (OSError, KeyError):
        return f"{platform.system()} {platform.release()}"


def file_manager():
    return {"darwin": "Finder", "win32": "File Explorer"}.get(sys.platform, "the file manager")


def report_url(version, system):
    """The bug form on GitHub. Only the version and the system are filled in."""
    return f"https://github.com/{REPOSITORY}/issues/new?" + urlencode({"template": "bug.yml", "version": version, "os": system})


def outside_environment():
    """A built Linux app points LD_LIBRARY_PATH at its own libraries. Other programs must not get them."""
    environment = dict(os.environ)
    if getattr(sys, "frozen", False) and sys.platform.startswith("linux"):
        before = environment.pop("LD_LIBRARY_PATH_ORIG", None)
        environment.pop("LD_LIBRARY_PATH", None)
        if before:
            environment["LD_LIBRARY_PATH"] = before
    return environment


def _run(command):
    """Run a command that opens something. Raises OSError if it cannot."""
    try:
        done = subprocess.run(command, env=outside_environment(), capture_output=True, timeout=10)
    except subprocess.TimeoutExpired:
        return  # Still running, so it did open.
    # Explorer answers 1 even when it worked.
    if done.returncode and sys.platform != "win32":
        raise OSError(done.stderr.decode("utf-8", "replace").strip() or f"The command ended with code {done.returncode}.")


def open_page(url):
    """Open a web page in the browser of the user."""
    if sys.platform.startswith("linux"):
        _run(["xdg-open", url])
    elif not webbrowser.open(url):
        raise OSError("No browser could be opened.")


def show_command(path):
    if sys.platform == "darwin":
        return ["open", "-R", str(path)]
    if sys.platform == "win32":
        # Explorer reads its own command line, and needs the quotes exactly here.
        return f'explorer /select,"{path}"'
    return ["xdg-open", str(Path(path).parent)]


def show_file(path):
    """Show a file in the file manager."""
    if not Path(path).exists():
        raise FileNotFoundError("The file does not exist.")
    _run(show_command(path))
