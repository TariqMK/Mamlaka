"""Checks the Python side: the files that the page needs, and the answers that it gets."""
import base64
import time

import pytest

from mamlaka import app


def test_page_and_its_files_are_served():
    client = app.create_server().test_client()
    assert client.get("/api/about").json["version"].startswith("v")
    for name in ("", "style.css", "js/app.js", "js/planar.js", "js/render.js", "js/library.js", "js/project.js", "js/text.js", "js/errors.js", "js/help.js", "licences.txt", "icon.png", "js/page.js", "js/load.js", "js/film.js", "js/video.js", "js/change.js", "vendor/d3-geo.min.js", "fonts/NotoNastaliq.ttf",
                 "data/base-50m.json", "data/base-10m.json", "data/countries.json"):
        assert client.get(f"/{name}").status_code == 200, name
    assert client.get("/../app.py").status_code == 404


@pytest.mark.parametrize("space, size", [
    ((0, 0, 2560, 1400), (1280, 820, 640, 290)),
    ((0, 0, 1024, 728), (1024, 728, 0, 0)),
    ((0, 40, 1440, 860), (1280, 820, 80, 60)),  # The taskbar is at the top.
    ((0, 0, 800, 500), (900, 600, 0, 0)),  # Never below the smallest size that the page fits in.
    (None, (1280, 820, None, None)),
])
@pytest.mark.parametrize("system", ["win32", "darwin"])
def test_the_first_window_fits_the_screen(monkeypatch, space, size, system):
    class Window:
        initial_width, initial_height = app.SIZE
        initial_x = initial_y = None

    monkeypatch.setattr(app.sys, "platform", system)
    monkeypatch.setattr(app, "screen_space", lambda: space)
    app.fit_screen(Window)
    assert (Window.initial_width, Window.initial_height) == size[:2]
    # The other systems put the window in the middle themselves.
    assert (Window.initial_x, Window.initial_y) == (size[2:] if system == "win32" else (None, None))


def test_an_unknown_screen_keeps_the_normal_size(monkeypatch):
    class Window:
        initial_width, initial_height = app.SIZE

    monkeypatch.setattr(app, "screen_space", lambda: 1 / 0)
    app.fit_screen(Window)
    assert (Window.initial_width, Window.initial_height) == app.SIZE


def test_scripts_and_the_text_engine_have_the_right_type():
    client = app.create_server().test_client()
    for name, kind in {"js/app.js": "text/javascript", "vendor/bidi.min.mjs": "text/javascript", "vendor/harfbuzz/harfbuzz.wasm": "application/wasm"}.items():
        assert client.get(f"/{name}").mimetype == kind


def test_page_loads_nothing_from_the_internet():
    page = (app.WEB / "index.html").read_text(encoding="utf-8")
    assert "http" not in page


def test_export_is_saved_or_cancelled(tmp_path):
    class Window:
        answer = [str(tmp_path / "map.png")]

        def create_file_dialog(self, *_, **__):
            return self.answer

    api = app.Api(tmp_path)
    api._window = Window()
    content = base64.b64encode(b"\x89PNG").decode()
    assert api.save_export("map", "png", content) == {"result": "map.png"}
    assert (tmp_path / "map.png").read_bytes() == b"\x89PNG"
    Window.answer = None
    assert api.save_export("map", "png", content) == {"result": None}


def test_errors_reach_the_page_in_words(tmp_path):
    api = app.Api(tmp_path)
    assert "result" in api.start()
    assert api.read_project("missing.mamlaka") == {"error": "The file is no longer there."}
    assert "error" in api.read_project("../settings.json")
    assert api.undo_trash() == {"error": "There is no deleted project to put back."}


def test_a_folder_that_cannot_be_used_is_reported(tmp_path):
    (tmp_path / "file").write_text("")
    assert app.Api(tmp_path / "file" / "data").start()["result"]["problem"]


def test_the_window_closes_only_after_the_last_save(tmp_path):
    class Window:
        destroyed = 0

        def destroy(self):
            self.destroyed += 1

        def evaluate_js(self, _):
            api.close_now(self.saved)

    api = app.Api(tmp_path)
    api._window = window = Window()
    window.saved = False
    api._save_then_close()
    assert window.destroyed == 0 and api._may_close, "A failed save keeps the window open once"
    api._may_close, window.saved = False, True
    assert api._on_closing() is False
    for _ in range(50):
        if window.destroyed:
            break
        time.sleep(0.1)
    assert window.destroyed == 1


def test_a_window_that_cannot_open_is_explained(monkeypatch):
    said = []
    monkeypatch.setattr(app, "create_window", lambda: (_ for _ in ()).throw(RuntimeError("no web view")))
    monkeypatch.setattr(app, "tell_user", said.append)
    monkeypatch.setattr(app.app_log, "start", lambda *_: None)  # The real log is in the real data folder.
    with pytest.raises(SystemExit) as stop:
        app.main()
    assert stop.value.code == 1
    assert "could not open its window" in said[0] and "no web view" in said[0]


def test_every_bundled_part_has_its_licence():
    text = (app.WEB / "licences.txt").read_text(encoding="utf-8")
    fonts = [f.stem[4:] for f in (app.WEB / "fonts").glob("OFL-*.txt")]
    assert len(fonts) == len(list((app.WEB / "fonts").glob("*.ttf")))
    for name in [*fonts, "d3-geo", "HarfBuzz", "bidi-js", "Lucide", "Flask", "pywebview", "Send2Trash", "truststore", "av 15", "FFmpeg", "x264"]:
        assert name in text, name


def test_linux_gets_the_window_icon(monkeypatch):
    monkeypatch.setattr(app.sys, "platform", "linux")
    monkeypatch.setenv("QTWEBENGINE_DISABLE_SANDBOX", "0")
    assert app.Path(app.web_view()["icon"]).read_bytes().startswith(b"\x89PNG")
