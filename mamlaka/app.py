"""The desktop window. Python serves the interface and saves files. JavaScript does the map."""
import base64
import functools
import json
import logging
import mimetypes
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import webview
from flask import Flask, jsonify, request

from mamlaka import app_log, system, update_check
from mamlaka._version import __version__
from mamlaka.store import Store, data_folder, file_stem, trash_name, write_safely
from mamlaka.video import Video

log = logging.getLogger("mamlaka.app")
export_log = logging.getLogger("mamlaka.export")
projects_log = logging.getLogger("mamlaka.projects")
settings_log = logging.getLogger("mamlaka.settings")

VERSION = f"v{__version__.replace('.dev0', '-dev')}"
ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
WEB = ROOT / "mamlaka" / "web"
SIZE, MIN_SIZE = (1280, 820), (900, 600)  # Of the window.
# Windows can give these files a wrong type from its registry, and the page then refuses them.
for ending, kind in {".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".ttf": "font/ttf"}.items():
    mimetypes.add_type(kind, ending)

FILE_TYPES = {"svg": "SVG image (*.svg)", "png": "PNG image (*.png)", "mp4": "MP4 video (*.mp4)"}
PROJECT_TYPES = ("Mamlaka project (*.mamlaka)",)
WAITS = {"choose_folder", "choose_project", "save_copy", "save_export", "start_video", "finish_video", "check_updates"}


def create_server(add_frame=None):
    """`add_frame` takes the frames of a video. They are too large for the other link between the page and Python."""
    server = Flask(__name__, static_folder=str(WEB), static_url_path="")

    @server.get("/")
    def index():
        return server.send_static_file("index.html")

    @server.get("/api/about")
    def about():
        return jsonify(version=VERSION)

    @server.post("/video/<key>")
    def video(key):
        return jsonify(add_frame(key, request.get_data(), request.args.get("copies", 1, int), "packed" in request.args))

    return server


def answers(function):
    """Give the page either the result or a message in words, never a Python error."""

    @functools.wraps(function)
    def wrapper(*args):
        started = time.monotonic()
        try:
            result = function(*args)
            # The functions in WAITS wait for a person or for GitHub.
            if function.__name__ not in WAITS and time.monotonic() - started > 1:
                log.warning("%s was slow: %.1f s", function.__name__, time.monotonic() - started)
            return {"result": result}
        except update_check.UpdateError as error:  # Already in the log.
            return {"error": str(error)}
        except Exception as error:
            log.error("%s failed", function.__name__, exc_info=True)
            return {"error": in_words(error)}

    return wrapper


def in_words(error):
    if isinstance(error, json.JSONDecodeError):
        return "This file is damaged."
    if isinstance(error, FileNotFoundError):
        return str(error) if error.errno is None else "The file is no longer there."
    if isinstance(error, OSError):
        return error.strerror or str(error)
    return str(error) or type(error).__name__


def safe_settings(settings):
    """The settings for the log. Names of themes are typed by the user, so only their number is there."""
    return {key: len(value) if isinstance(value, (list, dict)) else value for key, value in settings.items()}


class Api:
    """The functions that the page can call."""

    def __init__(self, folder):
        self._window = None
        self._store = Store(folder)
        self._closing = False
        self._may_close = False
        self._saved = False
        self._answered = threading.Event()
        self._settings = {}
        self._video = None
        self._release_page = update_check.RELEASES_PAGE

    def _choose(self, kind, **options):
        chosen = self._window.create_file_dialog(kind, **options)
        if not chosen:
            return None
        return Path(chosen if isinstance(chosen, str) else chosen[0])

    @answers
    def start(self):
        """Settings for the page, or `problem` when the data folder cannot be used."""
        about = {"trash": trash_name(), "folder": str(self._store.folder), "files": system.file_manager()}
        try:
            self._store.prepare()
        except OSError as error:
            log.error("The data folder %s cannot be used", self._store.folder, exc_info=True)
            return {**about, "problem": error.strerror or str(error)}
        self._use_log_folder()
        settings, broken = self._store.read_settings()
        if broken:
            settings_log.warning("The settings could not be read. The old file is kept as %s", broken)
        self._settings = settings
        settings_log.info("Settings that differ from the defaults: %s", safe_settings(settings) or "none")
        return {**about, "settings": settings, "broken_settings": broken}

    @answers
    def choose_folder(self):
        chosen = self._choose(webview.FileDialog.FOLDER)
        if chosen:
            self._store = Store(chosen / "Mamlaka-data")
            log.info("The user chose the data folder %s", self._store.folder)
        return bool(chosen)

    @answers
    def save_settings(self, settings):
        self._store.write_settings(settings)
        old, new = safe_settings(self._settings), safe_settings(settings)
        self._settings = settings
        for key in new:
            if old.get(key) != new[key]:
                settings_log.info("%s: %s → %s", key, old.get(key), new[key])

    @answers
    def list_projects(self):
        found = self._store.list()
        projects_log.info("Listed %d projects", len(found))
        return found

    @answers
    def read_project(self, name):
        found = self._store.read(name)
        projects_log.info("Read %s (%d characters)", name, len(found["text"]))
        return found

    @answers
    def save_project(self, name, title, text, mark):
        started = time.monotonic()
        saved = self._store.save(name, title, text, mark)
        if saved["separate"]:
            projects_log.warning("Another program changed %s, so this version is now a separate project", name)
        projects_log.info("Saved %s (%d characters, %d ms)", saved["file"], len(text), (time.monotonic() - started) * 1000)
        return saved

    @answers
    def duplicate_project(self, name):
        copy = self._store.duplicate(name)
        projects_log.info("Duplicated %s as %s", name, copy)
        return copy

    @answers
    def trash_project(self, name):
        self._store.trash(name)
        projects_log.info("Moved %s to the %s", name, trash_name())

    @answers
    def undo_trash(self):
        name = self._store.undo_trash()
        projects_log.info("Put %s back", name)
        return name

    @answers
    def keep_broken(self, name):
        copy = self._store.keep_broken(self._store._path(name))
        projects_log.warning("%s cannot be read. A copy is kept as %s", name, copy)
        return copy

    @answers
    def choose_project(self):
        """Read a project from another folder. The file itself is never changed."""
        path = self._choose(webview.FileDialog.OPEN, file_types=PROJECT_TYPES)
        projects_log.info("Import %s", path or "cancelled")
        return path and {"name": path.name, "text": path.read_bytes().decode("utf-8-sig", "replace")}

    @answers
    def save_copy(self, name, text):
        path = self._choose(webview.FileDialog.SAVE, save_filename=f"{file_stem(name)}.mamlaka", file_types=PROJECT_TYPES)
        if path:
            write_safely(path, text.encode("utf-8"))
        projects_log.info("Save a copy: %s", path or "cancelled")
        return path and path.name

    @answers
    def save_export(self, name, kind, content):
        """Ask where to save an export. Returns the file name, or None when cancelled."""
        path = self._choose(webview.FileDialog.SAVE, save_filename=f"{file_stem(name)}.{kind}", file_types=(FILE_TYPES[kind],))
        if path:
            write_safely(path, base64.b64decode(content))
        export_log.info("Export file: %s", path or "cancelled")
        return path and path.name

    @answers
    def start_video(self, name, width, height, fps):
        """Ask where to save a video. Returns the key that its frames need, or None when cancelled."""
        path = self._choose(webview.FileDialog.SAVE, save_filename=f"{file_stem(name)}.mp4", file_types=(FILE_TYPES["mp4"],))
        export_log.info("Video file: %s", path or "cancelled")
        if not path:
            return None
        self._stop_video()
        video = Video(path, width, height, fps)
        # Another program on this computer cannot guess the key, so it cannot add frames.
        key = secrets.token_urlsafe(16)
        self._video = key, video
        return key

    def _video_of(self, key):
        if not self._video or self._video[0] != key:
            raise ValueError("The video was stopped.")
        return self._video[1]

    def _stop_video(self):
        """Stop the video that is not finished, if there is one, and remove its file."""
        now, self._video = self._video, None
        if now:
            now[1].cancel()

    @answers
    def _add_frame(self, key, pixels, copies, packed):
        self._video_of(key).add(pixels, copies, packed)

    @answers
    def finish_video(self, key):
        video = self._video_of(key)
        self._video = None
        video.finish()
        export_log.info("Saved the video: %d frames, %d KB", video.frames, video.path.stat().st_size / 1000)
        return video.path.name

    @answers
    def cancel_video(self, key):
        if self._video and self._video[0] == key:
            self._stop_video()

    @answers
    def log(self, level, area, text):
        """A line for the log file from the page."""
        if level in ("info", "warning", "error") and re.fullmatch(r"[a-z]{1,20}", str(area)):
            getattr(logging.getLogger(f"mamlaka.{area}"), level)("%s", str(text)[:8000])

    @answers
    def view_logs(self):
        """Show the log file in the file manager. Returns its path and, if that fails, the problem."""
        return self._view_logs()

    def _use_log_folder(self):
        if app_log.handler and not app_log.handler.use(self._store.folder):
            log.warning("The log file cannot be written")

    def _view_logs(self):
        self._use_log_folder()
        path = self._store.folder / "Mamlaka.log"
        try:
            system.show_file(path)
        except OSError as error:
            log.warning("The log file could not be shown", exc_info=True)
            return {"path": str(path), "problem": error.strerror or str(error)}
        return {"path": str(path), "problem": None}

    @answers
    def report_problem(self):
        """Open the bug form in the browser. The app itself sends nothing."""
        log.info("Opened the bug form in the browser")
        system.open_page(system.report_url(VERSION, system.os_name()))

    @answers
    def check_updates(self):
        info = update_check.check(VERSION)
        headline, detail = update_check.summary(info)
        self._release_page = info.url
        offer = info.newer or info.dev_build or info.branch_build
        return {"headline": headline, "detail": detail, "latest": info.latest, "newer": info.newer,
                "offer": offer, "notes": info.notes if offer else ""}

    @answers
    def open_release_page(self):
        system.open_page(self._release_page)

    def close_now(self, saved):
        """The page calls this after its last save. If that failed, the window stays open once."""
        self._saved = bool(saved)
        self._answered.set()

    def _on_closing(self):
        """Hold the window open until the page has saved the last change."""
        if self._may_close:
            return True
        if not self._closing:
            self._closing = True
            threading.Thread(target=self._save_then_close, daemon=True).start()
        return False

    def _save_then_close(self):
        self._answered.clear()
        self._window.evaluate_js(
            "window.saveBeforeClose ? window.saveBeforeClose() : window.pywebview.api.close_now(true); null"
        )
        # When the page does not answer, waiting longer cannot help.
        answered = self._answered.wait(10)
        close = self._saved if answered else True
        if not (answered and self._saved):
            log.warning("Closing: %s", "the last save failed" if answered else "the page did not answer")
        self._may_close = True
        self._closing = False
        if close:
            # pywebview still has to answer the page. It waits forever if the window is already gone.
            time.sleep(0.2)
            self._window.destroy()


def screen_space():
    """The part of the main screen that a window can use: left, top, width and height. None if not known."""
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        area = wintypes.RECT()
        if not ctypes.windll.user32.SystemParametersInfoW(0x30, 0, ctypes.byref(area), 0):  # SPI_GETWORKAREA
            return None
        scale = ctypes.windll.user32.GetDpiForSystem() / 96
        return tuple(int(v / scale) for v in (area.left, area.top, area.right - area.left, area.bottom - area.top))
    if sys.platform == "darwin":
        from AppKit import NSScreen

        size = NSScreen.mainScreen().visibleFrame().size
        return 0, 0, int(size.width), int(size.height) - 28  # The title bar is not part of the window size.
    screen = webview.screens[0]
    return 0, 0, screen.width, screen.height - 80  # Room for the title bar and the bar of the desktop.


def fit_screen(window):
    """Make the first window smaller if the screen is small. Runs just before the window is made."""
    try:
        space = screen_space()
    except Exception:  # The normal size is always possible.
        log.warning("The size of the screen is not known", exc_info=True)
        return
    if not space:
        return
    left, top, across, down = space
    window.initial_width = width = max(MIN_SIZE[0], min(SIZE[0], across))
    window.initial_height = height = max(MIN_SIZE[1], min(SIZE[1], down))
    if sys.platform == "win32":  # Windows puts a new window anywhere, also partly off the screen.
        window.initial_x = left + max(0, (across - width) // 2)
        window.initial_y = top + max(0, (down - height) // 2)


def create_window(folder=None, **options):
    api = Api(folder or data_folder())
    api._window = webview.create_window(
        "Mamlaka", create_server(api._add_frame), js_api=api, width=SIZE[0], height=SIZE[1], min_size=MIN_SIZE,
        background_color="#161616", **options
    )
    api._window.events.initialized += lambda: fit_screen(api._window)
    api._window.events.closing += api._on_closing
    return api._window


def leave(window, code=0):
    """End the process, even if pywebview still waits for a closed page. Saves are finished first."""
    window._js_api._stop_video()
    with window._js_api._store._lock:
        app_log.end()
        for stream in (sys.stdout, sys.stderr):
            if stream:
                stream.flush()
        os._exit(code)


def tell_user(message):
    """Show a message when there is no window to show it in."""
    if sys.platform == "win32":
        import ctypes

        ctypes.windll.user32.MessageBoxW(None, message, "Mamlaka", 0x10)
    elif sys.platform == "darwin":
        # The message goes in as an argument, so nothing in it can run as a script.
        script = ["-e", "on run argv", "-e", 'display alert "Mamlaka" message (item 1 of argv) as critical', "-e", "end run"]
        subprocess.run(["osascript", *script, message], check=False, capture_output=True)
    if sys.stderr:
        print(message, file=sys.stderr)


def help_menu(window):
    """macOS has one menu bar for every app. On other systems the Help button is enough."""
    if sys.platform != "darwin":
        return []
    from webview.menu import Menu, MenuAction, MenuSeparator

    def show(name):
        return lambda: window.evaluate_js(f"window.openHelp && window.openHelp('{name}'); null")

    def logs():
        answer = window._js_api._view_logs()
        if answer["problem"]:
            window.evaluate_js(f"window.showLogProblem && window.showLogProblem({json.dumps(answer)}); null")

    return [Menu("Help", [
        MenuAction("About Mamlaka", show("about")), MenuAction("Keyboard Shortcuts", show("shortcuts")),
        MenuSeparator(), MenuAction("View Logs", logs), MenuAction("Report a Problem…", window._js_api.report_problem),
    ])]


def web_view():
    """Options for the web view. A built Linux app carries Qt, so it must not look for GTK first."""
    if not sys.platform.startswith("linux"):
        return {}

    def setting(name):
        try:
            return Path("/proc/sys/kernel", name).read_text().strip()
        except OSError:
            return None

    # Some systems, such as Ubuntu 24.04, do not let Qt make its sandbox, and Qt then stops the app.
    # The page is part of Mamlaka and loads nothing from the internet.
    if setting("apparmor_restrict_unprivileged_userns") == "1" or setting("unprivileged_userns_clone") == "0":
        os.environ.setdefault("QTWEBENGINE_DISABLE_SANDBOX", "1")
        log.info("This system blocks the sandbox of Qt, so it is off")
    # Windows and macOS take the icon from the app file. Linux needs it here.
    return {"icon": str(WEB / "icon.png"), **({"gui": "qt"} if getattr(sys, "frozen", False) else {})}


# Draws a real picture, so the map, the fonts, the text engine and the link to Python must all work.
SELF_TEST_JS = """window.selfTest = null; (async () => {
  const size = async (kind) => (await window.mamlaka.makeExport(kind, 2000)).size;
  await window.mamlaka.loadDetail();
  const licences = (await (await fetch('licences.txt')).text()).length;
  window.selfTest = { svg: await size('svg'), png: await size('png'), licences, version: document.querySelector('#version').textContent };
})().catch((e) => { window.selfTest = { error: String(e) }; }); null"""


def video_test(path):
    """Make a short video. This proves that the video library is in the build."""
    video = Video(path, 64, 36, 30)
    for shade in range(0, 250, 10):
        video.add(bytes([shade, 80, 120, 255]) * (64 * 36))
    video.finish()
    if b"avc1" not in path.read_bytes():
        raise ValueError("The video is not H.264.")


def self_test():
    """Start the whole app in a hidden window with an empty data folder, and check that no part is missing."""
    folder = Path(tempfile.mkdtemp(prefix="mamlaka-self-test-"))

    def finish(problem=None):
        if sys.stdout:  # A Windows build has no console.
            print(f"Self-test failed: {problem}" if problem else f"Mamlaka {VERSION}", flush=True)
        app_log.end()
        shutil.rmtree(folder, ignore_errors=True)
        os._exit(1 if problem else 0)

    def wait(window, test, what):
        end = time.monotonic() + 20
        while time.monotonic() < end:
            answer = window.evaluate_js(test)
            if answer:
                return answer
            time.sleep(0.1)
        said = window.evaluate_js("document.querySelector('#failure[open]') ? document.querySelector('#failure-details').textContent : ''")
        raise TimeoutError(f"{what} did not finish. {said}")

    def run(window):
        try:
            update_check.ssl_context()
            if not window.events.loaded.wait(20):
                raise TimeoutError("The page did not load.")
            wait(window, "!!(window.mamlaka && window.mamlaka.library.status().ready && document.querySelector('#version').textContent)", "The start")
            window.evaluate_js(SELF_TEST_JS)
            made = wait(window, "window.selfTest", "The export")
            if made.get("error") or made["version"] != VERSION or min(made["svg"], made["png"], made["licences"]) < 10000:
                raise ValueError(f"Not as expected: {made}")
            video_test(folder / "test.mp4")
            finish()
        except BaseException as error:
            finish(repr(error))

    timer = threading.Timer(55, finish, ["No answer after 55 seconds"])
    timer.daemon = True
    timer.start()
    try:
        app_log.start(folder / "data", VERSION)
        window = create_window(folder / "data", hidden=True)
        webview.start(run, window, **web_view())
        finish("The window closed too early")
    except Exception as error:
        finish(repr(error))


def main():
    if "--self-test" in sys.argv[1:]:
        self_test()
    app_log.start(data_folder(), VERSION)
    try:
        window = create_window()
        webview.start(menu=help_menu(window), **web_view())
    except Exception as error:  # Without a window, this message is all that the user sees.
        log.critical("The window could not open", exc_info=True)
        advice = {
            "win32": "Install the Microsoft Edge WebView2 Runtime, then start Mamlaka again.",
            "linux": "Install WebKitGTK or QtWebEngine, then start Mamlaka again.",
        }.get(sys.platform, "Start Mamlaka again.")
        tell_user(f"Mamlaka could not open its window. {advice} Your projects are not affected.\n\n{error}")
        sys.exit(1)
    leave(window)
