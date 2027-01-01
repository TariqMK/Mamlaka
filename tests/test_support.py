"""Checks the log file, the update check, the bug form and the self-test. Nothing here uses the internet."""
import io
import json
import logging
import os
import ssl
import subprocess
import sys
import threading
import urllib.error
from pathlib import Path, PurePosixPath

import pytest

from mamlaka import app, app_log, system, update_check

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def started(tmp_path):
    """The log as the app starts it. Everything that it changes in Python is put back."""
    hooks = sys.excepthook, sys.unraisablehook, threading.excepthook
    root = logging.getLogger()
    level = root.level
    app_log.start(tmp_path, "v1.2.3")
    yield tmp_path / "Mamlaka.log"
    app_log.end()
    logging.captureWarnings(False)
    root.setLevel(level)
    sys.excepthook, sys.unraisablehook, threading.excepthook = hooks


# ------------------------------------------------------------ the log file

def test_the_log_starts_with_a_header_and_ends_once(started):
    app_log.end()
    app_log.end()
    text = started.read_text(encoding="utf-8")
    assert "Mamlaka v1.2.3 (release, run from source)" in text and system.os_name() in text
    assert text.count("Session ended") == 1 and "did not close normally" not in text


def test_a_session_without_an_end_is_reported(started):
    started.write_text("2026-01-01 INFO [app] Working\n")
    app_log.handler.use(started.parent / "other")
    app_log.handler.use(started.parent)
    assert "did not close normally" in started.read_text(encoding="utf-8")


def test_the_log_keeps_the_newest_whole_lines(tmp_path):
    handler = app_log.LogFile(max_bytes=5000, keep_bytes=2000)
    handler.use(tmp_path)
    for number in range(200):
        handler.handle(logging.LogRecord("mamlaka.map", logging.INFO, "", 0, "Line %d ends", (number,), None))
    lines = (tmp_path / "Mamlaka.log").read_text(encoding="utf-8").splitlines()
    assert lines[0] == "--- older entries removed ---"
    assert all(line.endswith("ends") and " [map] Line " in line for line in lines[1:])
    assert lines[-1].endswith("Line 199 ends") and (tmp_path / "Mamlaka.log").stat().st_size <= 5000
    handler.close()


def test_lines_wait_until_a_folder_can_be_used(tmp_path):
    (tmp_path / "file").write_text("")
    handler = app_log.LogFile()
    assert handler.use(tmp_path / "file" / "data") is False
    handler.handle(logging.LogRecord("mamlaka.app", logging.INFO, "", 0, "Early", (), None))
    assert handler.use(tmp_path / "data") is True
    assert "Early" in (tmp_path / "data" / "Mamlaka.log").read_text(encoding="utf-8")
    handler.close()


def test_the_home_folder_is_hidden():
    assert app_log.hide_home("In /Users/sam/Maps and /Users/samuel/x", "/Users/sam") == "In ~/Maps and /Users/samuel/x"
    for path in (r"C:\Users\Sam\Maps", "c:/users/sam/Maps", r"C:\\Users\\Sam\Maps"):
        assert app_log.hide_home(path, r"C:\Users\Sam") in (r"~\Maps", "~/Maps")


def test_errors_on_every_thread_reach_the_log_without_the_home_folder(started):
    def fail():
        raise RuntimeError(f"Problem in {Path.home() / 'Maps'}")

    thread = threading.Thread(target=fail, name="worker")
    thread.start()
    thread.join()
    try:
        fail()
    except RuntimeError:
        sys.excepthook(*sys.exc_info())
    api = app.Api(started.parent)
    assert "error" in api.read_project("missing.mamlaka")
    text = started.read_text(encoding="utf-8")
    assert text.count("Traceback") == 3 and text.count(f"Problem in ~{os.sep}Maps") == 2 and "read_project failed" in text
    assert str(Path.home()) not in text


def test_what_the_user_types_is_not_logged(started):
    api = app.Api(started.parent)
    api.start()
    api.save_settings({"mode": "take", "themes": [{"name": "Secret theme"}]})
    api.save_settings({"mode": "dispute", "themes": [{"name": "Secret theme"}]})
    api.save_project(None, "My map", '{"title":"My map","secret":"Secret empire"}', None)
    api.log("info", "map", "Changed")
    api.log("info", "not an area!", "Refused area")
    text = started.read_text(encoding="utf-8")
    assert "mode: take → dispute" in text and "Saved My map.mamlaka" in text and "[map] Changed" in text
    assert "Secret" not in text and "Refused area" not in text


@pytest.mark.parametrize("name, expected", [
    ("darwin", ["open", "-R", "/d/Mamlaka.log"]),
    ("win32", 'explorer /select,"/d/Mamlaka.log"'),
    ("linux", ["xdg-open", "/d"]),
])
def test_the_file_manager_gets_the_right_command(monkeypatch, name, expected):
    monkeypatch.setattr(system.sys, "platform", name)
    # A Path of this computer would turn the slashes round on Windows.
    monkeypatch.setattr(system, "Path", PurePosixPath)
    assert system.show_command("/d/Mamlaka.log") == expected


def test_a_file_manager_that_fails_is_reported_with_the_path(started, monkeypatch):
    def fail(_):
        raise OSError("no file manager")

    monkeypatch.setattr(system, "_run", fail)
    answer = app.Api(started.parent).view_logs()["result"]
    assert answer == {"path": str(started), "problem": "no file manager"}


# ------------------------------------------------------------ the bug form

def test_the_bug_form_gets_only_the_version_and_the_system(monkeypatch, tmp_path):
    url = system.report_url("v0.0.0-dev", "Ubuntu 24.04 & more")
    assert url == "https://github.com/TariqMK/Mamlaka/issues/new?template=bug.yml&version=v0.0.0-dev&os=Ubuntu+24.04+%26+more"
    opened = []
    monkeypatch.setattr(system, "open_page", opened.append)
    assert app.Api(tmp_path).report_problem() == {"result": None}
    assert opened == [system.report_url(app.VERSION, system.os_name())]
    form = (ROOT / ".github/ISSUE_TEMPLATE/bug.yml").read_text(encoding="utf-8")
    assert "id: version" in form and "id: os" in form


# ------------------------------------------------------------ the update check

def info(current, latest="v1.10.0"):
    return update_check.parse_release({"tag_name": latest, "html_url": "https://github.com/x", "body": " Notes "}, current)


def test_versions_are_compared_as_numbers():
    assert update_check.parse_version(" v1.10.0 ") == (1, 10, 0) and update_check.parse_version("v1.0.0-dev") is None
    assert update_check.is_newer("v0.10.0", "v0.9.0") and not update_check.is_newer("v0.9.0", "v0.10.0")
    for current, start in {"v1.9.0": "Mamlaka v1.10.0 is available", "v1.10.0": "Mamlaka is up to date", "v0.0.0-dev": "This is a development build", "v1.11.0-new-sync.1": "This is a test build"}.items():
        assert update_check.summary(info(current))[0].startswith(start)
    assert not info("v0.0.0-dev").newer and not info("v1.0.0-new-sync.1").newer


def test_only_safe_pages_are_opened():
    assert info("v1.0.0").url == "https://github.com/x" and info("v1.0.0").notes == "Notes"
    for url in (None, 5, "http://github.com/x", "file:///x"):
        found = update_check.parse_release({"tag_name": "v1.0.0", "html_url": url}, "v1.0.0")
        assert found.url == update_check.RELEASES_PAGE and found.notes == ""
    for data in ([], {}, {"tag_name": 5}, {"tag_name": "latest"}):
        with pytest.raises(update_check.UpdateError, match="can't read"):
            update_check.parse_release(data, "v1.0.0")


def test_the_check_sends_one_safe_request(monkeypatch):
    seen = []

    def urlopen(request, timeout, context):
        seen.append((request, timeout, context))
        return io.BytesIO(json.dumps({"tag_name": "v1.1.0"}).encode())

    monkeypatch.setattr(update_check.urllib.request, "urlopen", urlopen)
    assert update_check.check("v1.0.0").newer
    (request, timeout, context), = seen
    assert request.full_url == "https://api.github.com/repos/TariqMK/Mamlaka/releases/latest" and timeout == 10
    assert request.headers == {"User-agent": "Mamlaka/1.0.0", "Accept": "application/vnd.github+json"}
    assert context.verify_mode == ssl.CERT_REQUIRED and context.check_hostname
    if sys.version_info >= (3, 10):
        import truststore

        assert isinstance(context, truststore.SSLContext)


@pytest.mark.parametrize("answer, message", [
    (404, "No Mamlaka releases are published yet."),
    (403, "GitHub limits how often"),
    (429, "GitHub limits how often"),
    (500, "GitHub answered with error 500."),
    (urllib.error.URLError("no route"), "Can't reach GitHub: no route."),
    (TimeoutError("timed out"), "Can't reach GitHub: timed out."),
    (b"<html>", "can't read"),
])
def test_every_problem_has_a_message(monkeypatch, tmp_path, answer, message):
    def urlopen(request, **_):
        if isinstance(answer, bytes):
            return io.BytesIO(answer)
        raise urllib.error.HTTPError(request.full_url, answer, "", {}, None) if isinstance(answer, int) else answer

    monkeypatch.setattr(update_check.urllib.request, "urlopen", urlopen)
    assert message in app.Api(tmp_path).check_updates()["error"]


def test_the_release_page_is_the_one_from_the_check(monkeypatch, tmp_path):
    opened = []
    monkeypatch.setattr(system, "open_page", opened.append)
    monkeypatch.setattr(update_check, "check", lambda current: info("v1.0.0"))
    api = app.Api(tmp_path)
    api.open_release_page()
    assert api.check_updates()["result"]["offer"] is True
    api.open_release_page()
    assert opened == [update_check.RELEASES_PAGE, "https://github.com/x"]


# ------------------------------------------------------------ the self-test

@pytest.mark.skipif(sys.platform.startswith("linux") and not os.environ.get("DISPLAY"), reason="needs a screen")
def test_the_self_test_passes_from_source():
    done = subprocess.run([sys.executable, "-m", "mamlaka", "--self-test"], cwd=ROOT, capture_output=True, text=True, timeout=90)
    assert done.returncode == 0, done.stdout + done.stderr
    assert done.stdout.splitlines()[-1] == f"Mamlaka {app.VERSION}"
