"""End-to-end check in the real app window: draw, undo, measure speed and export.

Usage: python scripts/check_e2e.py <output folder> [step ...]
Runs every step, or only the named steps.
Writes report.json, the exported files, a video and, on macOS, pictures of the app window.
Keep the window visible while it runs. The native file dialogs and the Trash are replaced, so they
are not tested. The answer of GitHub to the update check is made up. Projects go in <output folder>/data, never in the real data folder.
"""
import json
import subprocess
import sys
import threading
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import webview  # noqa: E402
from flask import abort, request  # noqa: E402

from mamlaka import app, app_log, store, update_check  # noqa: E402
from mamlaka.app import create_window, help_menu, leave  # noqa: E402

CHECK_JS = (Path(__file__).parent / "check_e2e.js").read_text(encoding="utf-8")

SMALLEST = (900, 600)
HIDDEN = set()  # Files that the server says are missing.
UNSTEADY = {}  # Files that fail, and how many more times.
BROKEN = b'{"schema_version":1,"title":"Broken","map":{"proj'
# Type a title, as a person does, and leave it unfinished.
CLOSE_JS = """document.querySelector('#new-empire').click(); document.querySelector('#title').focus();
document.querySelector('#title').select(); document.execCommand('insertText', false, 'Closed in time'); null"""
# Names every control that is cut off at the side of the smallest window, and the settings if they cover the date bar.
SMALL_JS = """[...document.querySelectorAll('header *, #options *, aside *, #dates > button')].filter(e => {
  const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < -1 || (e.id === 'settings' && r.bottom > document.querySelector('main').getBoundingClientRect().bottom + 1));
}).map(e => e.id || e.textContent.trim().slice(0, 30)).join(', ')"""


def run(window, out):
    report = {"error": "The check did not finish."}
    try:
        wait(window, "!!(window.mamlaka && window.pywebview && window.pywebview.api && window.mamlaka.library.status().ready)", 30)
        window.create_file_dialog = lambda kind, save_filename="Copy.mamlaka", **k: str(out / save_filename)
        (out / "data" / "Projects" / "Broken.mamlaka").write_bytes(BROKEN)
        window.evaluate_js(CHECK_JS + "\n;null")
        names = sys.argv[2:] or window.evaluate_js("Object.keys(window.checks)")
        report = {}
        for name in names:
            started = time.time()
            window.evaluate_js(
                f"window.done=null;window.checks[{json.dumps(name)}]()"
                ".then(r=>{window.done={ok:true,result:r??null}},e=>{window.done={ok:false,result:String(e)+' '+String(e&&e.stack||'')}});null"
            )
            try:
                wait(window, "!!window.done", 60)
                report[name] = window.evaluate_js("window.done")
            except TimeoutError:
                report[name] = {"ok": False, "result": "No answer after 60 seconds"}
            report[name]["seconds"] = round(time.time() - started, 2)
            (out / "report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
            picture(window, out / f"window-{name}.png")
        if "video" in report:
            report["video file"] = video_file(out, report["video"]["result"])
        window.resize(*SMALLEST)
        time.sleep(0.8)
        fits = window.evaluate_js(SMALL_JS)
        report["smallest window"] = {"ok": not fits, "result": fits or "Everything fits", "seconds": 1}
        picture(window, out / "window-smallest.png")
        report["reopen"] = reopen(window)
        picture(window, out / "window-reopen.png")
        report["unsteady file"] = unsteady_file(window)
        report["missing file"] = missing_file(window, out)
        # Change something and close the window at once. main() looks for the change in the file.
        window.evaluate_js(CLOSE_JS)
    except Exception as error:  # Keep the report, whatever fails.
        report["error"] = repr(error)
    finally:
        (out / "report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
        close_like_a_user(window)


def video_file(out, made):
    """Read the video again. It must have every frame, and Cancel must leave nothing."""
    import av

    with av.open(str(out / "Video check.mp4")) as file:
        sizes = [(f.width, f.height) for f in file.decode(video=0)]
    left = [p.name for p in out.iterdir() if p.name.startswith(".saving-") or p.name == "Cancelled.mp4"]
    ok = isinstance(made, dict) and sizes == [tuple(made["size"])] * made["frames"] and not left
    return {"ok": ok, "result": f"{len(sizes)} frames, {sizes[0]}, left: {left}", "seconds": 0}


def reopen(window):
    """Load the page again, as after a restart. The last project must come back exactly."""
    saved = "window.mamlaka && !window.mamlaka.library.status().dirty && window.mamlaka.library.status().file"
    wait(window, f"!!({saved})", 10)
    before = window.evaluate_js("window.mamlaka.written()")
    window.evaluate_js("window.mamlaka = null; location.reload(); null")
    time.sleep(0.5)
    wait(window, f"!!({saved})", 20)
    after = window.evaluate_js("window.mamlaka.written()")
    return {"ok": before == after and len(after) > 1000, "result": f"{len(after)} characters", "seconds": 0}


def unsteady_file(window):
    """Start while two files fail twice. The app must read them again and open as usual."""
    UNSTEADY.update({"/data/base-50m.json": 2, "/fonts/NotoNaskh.ttf": 2})
    window.evaluate_js("window.mamlaka = null; location.reload(); null")
    time.sleep(0.5)
    wait(window, "!!(window.mamlaka && window.mamlaka.library.status().file)", 20)
    shown = window.evaluate_js("document.querySelector('#failure').open")
    return {"ok": not any(UNSTEADY.values()) and not shown, "result": f"left: {UNSTEADY}, error shown: {shown}", "seconds": 0}


def missing_file(window, out):
    """Start without a map file. The window must say so, and work after Reload when it is back."""
    HIDDEN.add("/data/base-50m.json")
    window.evaluate_js("window.mamlaka = null; location.reload(); null")
    time.sleep(0.5)
    try:
        wait(window, "!!document.querySelector('#failure[open]')", 10)
        picture(window, out / "window-missing_file.png")
        text = window.evaluate_js("document.querySelector('#failure-title').textContent + '. ' + document.querySelector('#failure-text').textContent")
    finally:
        HIDDEN.clear()
    window.evaluate_js("document.querySelector('#failure-reload').click(); null")
    time.sleep(0.5)
    wait(window, "!!(window.mamlaka && window.mamlaka.library.status().file)", 20)
    return {"ok": "base-50m" in text and "could not start" in text, "result": text, "seconds": 0}


def close_like_a_user(window):
    if sys.platform == "darwin":
        from PyObjCTools import AppHelper

        AppHelper.callAfter(window.native.performClose_, None)
    elif window._js_api._on_closing():
        window.destroy()


def wait(window, test, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if window.evaluate_js(test):
            return
        time.sleep(0.1)
    raise TimeoutError(test)


def picture(window, path):
    if sys.platform == "darwin":
        number = str(window.native.windowNumber())
        subprocess.run(["screencapture", "-x", "-o", "-l", number, str(path)], check=False)


def main():
    out = Path(sys.argv[1]).resolve()
    out.mkdir(parents=True, exist_ok=True)
    (out / "trash").mkdir(exist_ok=True)
    store.send2trash = lambda path: Path(path).rename(out / "trash" / Path(path).name)
    make = app.create_server

    def server_with_gaps(*options):
        server = make(*options)

        @server.before_request
        def gaps():
            if request.path in HIDDEN:
                abort(404)
            if UNSTEADY.get(request.path):
                UNSTEADY[request.path] -= 1
                abort(503)

        return server

    app.create_server = server_with_gaps
    update_check.check = lambda current: update_check.UpdateInfo("v1.0.0", "v1.1.0", update_check.RELEASES_PAGE, "Notes")
    app_log.start(out / "data", app.VERSION)
    window = create_window(out / "data")
    threading.Thread(target=lambda: (window.events.loaded.wait(30), run(window, out)), daemon=True).start()
    webview.start(menu=help_menu(window))
    report = json.loads((out / "report.json").read_text(encoding="utf-8"))
    last = out / "data" / "Projects" / "Closed in time.mamlaka"
    empires = json.loads(last.read_text(encoding="utf-8"))["empires"] if last.exists() else []
    report["close"] = {"ok": len(empires) > 1, "result": f"{len(empires)} empires in the saved file", "seconds": 0}
    untouched = (out / "data" / "Projects" / "Broken.mamlaka").read_bytes() == BROKEN
    report["broken file"] = {"ok": untouched, "result": "not changed" if untouched else "CHANGED", "seconds": 0}
    (out / "report.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(json.dumps(report, indent=1))
    leave(window, 0 if all(isinstance(r, dict) and r.get("ok") for r in report.values()) else 1)


if __name__ == "__main__":
    main()
