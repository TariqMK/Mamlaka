"""Checks that projects are never lost: safe writes, names, conflicts, the Trash and broken files."""
import json
import sys

import pytest

from mamlaka import store
from mamlaka.store import Store, file_stem


@pytest.fixture
def library(tmp_path, monkeypatch):
    """A store whose Trash is a folder in the test, so tests never touch the real one."""
    trash = tmp_path / "trash"
    trash.mkdir()

    def to_trash(path):
        store.os.rename(path, trash / store.Path(path).name)

    monkeypatch.setattr(store, "send2trash", to_trash)
    result = Store(tmp_path / "Mamlaka-data")
    result.prepare()
    result.trash_folder = trash
    return result


def text(title, more=""):
    return json.dumps({"schema_version": 1, "title": title, "more": more}, ensure_ascii=False)


def save(library, title, name=None, mark=None, more=""):
    return library.save(name, title, text(title, more), mark)


def names(library):
    return sorted(p.name for p in library.projects.iterdir())


def test_a_failed_save_keeps_the_old_file(library, monkeypatch):
    saved = save(library, "Map")
    old = (library.projects / "Map.mamlaka").read_bytes()

    def fail(*_):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(store.os, "replace", fail)
    with pytest.raises(OSError):
        save(library, "Map", saved["file"], saved["stamp"], "new")
    assert (library.projects / "Map.mamlaka").read_bytes() == old
    assert names(library) == ["Map.mamlaka"]


def test_projects_with_the_same_title_never_replace_each_other(library):
    first, second = save(library, "Map"), save(library, "Map", more="other")
    assert (first["file"], second["file"]) == ("Map.mamlaka", "Map 2.mamlaka")
    again = save(library, "Map", second["file"], second["stamp"])
    assert again["file"] == "Map 2.mamlaka"


def test_the_file_name_follows_the_title(library):
    saved = save(library, "Map")
    other = save(library, "Rome")
    saved = save(library, "Rome", saved["file"], saved["stamp"])
    assert saved["file"] == "Rome 2.mamlaka"
    assert json.loads(library.read(other["file"])["text"])["title"] == "Rome"
    saved = save(library, "ROMANS", saved["file"], saved["stamp"])
    saved = save(library, "romans", saved["file"], saved["stamp"])
    assert names(library) == ["Rome.mamlaka", "romans.mamlaka"]


def test_a_file_changed_by_another_window_is_left_alone(library):
    mine = save(library, "Map")
    save(library, "Map", mine["file"], mine["stamp"], "from another window")
    result = save(library, "Map", mine["file"], mine["stamp"], "mine")
    assert result["separate"] and result["file"] == "Map 2.mamlaka"
    assert json.loads(library.read("Map.mamlaka")["text"])["more"] == "from another window"


def test_a_project_deleted_outside_the_app_is_saved_again(library):
    mine = save(library, "Map")
    (library.projects / "Map.mamlaka").unlink()
    assert save(library, "Map", mine["file"], mine["stamp"])["file"] == "Map.mamlaka"


@pytest.mark.parametrize("title, stem", [
    ("The Pacific, 1550", "The Pacific, 1550"), ("1550/1600: a?", "1550-1600- a-"), ("../../x", "-..-x"),
    ("CON", "CON_"), ("com1.old", "com1.old_"), ("...", "Untitled map"), ("مملکت", "مملکت"), (" a. ", "a"),
    ("x.broken-2027-01-01", "x.broken-2027-01-01_"),
])
def test_file_names_work_on_every_system(title, stem):
    assert file_stem(title) == stem


def test_long_titles_make_valid_names(library):
    assert save(library, "م" * 300)["file"] in names(library)


@pytest.mark.parametrize("name", ["../settings.json", "a/b.mamlaka", "..\\a.mamlaka", "x.txt", "", None, "/etc/a.mamlaka"])
def test_names_from_the_page_cannot_leave_the_folder(library, name):
    for work in (library.read, library.trash, library.duplicate):
        with pytest.raises(ValueError):
            work(name)


def test_delete_goes_to_the_trash_and_undo_restores_the_exact_file(library):
    saved = save(library, "Map", more="مملکت")
    path = library.projects / saved["file"]
    before, modified = path.read_bytes(), path.stat().st_mtime_ns
    library.trash(saved["file"])
    assert not path.exists() and (library.trash_folder / "Map.mamlaka").read_bytes() == before
    assert library.undo_trash() == "Map.mamlaka"
    assert path.read_bytes() == before
    if sys.platform != "win32":
        assert path.stat().st_mtime_ns == modified


def test_undo_never_replaces_a_new_project(library):
    library.trash(save(library, "Map")["file"])
    save(library, "Map", more="new")
    with pytest.raises(FileExistsError):
        library.undo_trash()
    assert json.loads(library.read("Map.mamlaka")["text"])["more"] == "new"


def test_a_failed_delete_keeps_the_project(library, monkeypatch):
    saved = save(library, "Map")
    monkeypatch.setattr(store, "send2trash", lambda _: (_ for _ in ()).throw(OSError("no trash")))
    with pytest.raises(OSError):
        library.trash(saved["file"])
    assert names(library) == ["Map.mamlaka"]


def test_duplicate_changes_only_the_title(library):
    save(library, "Map", more=[0.1, 26.50001, "مملکت"])
    name = library.duplicate("Map.mamlaka")
    assert name == "Map copy.mamlaka"
    assert library.read(name)["text"] == json.dumps(
        {"schema_version": 1, "title": "Map copy", "more": [0.1, 26.50001, "مملکت"]}, ensure_ascii=False, separators=(",", ":"))


def test_a_broken_file_is_copied_once_and_not_listed(library):
    path = library.projects / "Map.mamlaka"
    path.write_bytes(b"{half a fi")
    copy = library.keep_broken(path)
    assert library.keep_broken(path) == copy
    assert path.read_bytes() == (library.projects / copy).read_bytes() == b"{half a fi"
    assert [p["file"] for p in library.list()] == ["Map.mamlaka"]


def test_the_list_shows_titles_newest_first(library):
    for i, title in enumerate(["Old", 'Quote " and \\ / مملکت']):
        path = library.projects / save(library, title)["file"]
        store.os.utime(path, (1000 + i, 1000 + i))
    assert [p["title"] for p in library.list()] == ['Quote " and \\ / مملکت', "Old"]


def test_settings_survive_a_byte_order_mark_and_broken_ones_are_kept(library):
    library.settings_file.write_bytes('{"mode": "dispute"}'.encode("utf-8-sig"))
    assert library.read_settings() == ({"mode": "dispute"}, None)
    library.settings_file.write_bytes(b"{broken")
    settings, copy = library.read_settings()
    assert settings == {} and (library.folder / copy).read_bytes() == b"{broken"


def test_the_data_folder_is_beside_the_built_app(monkeypatch, tmp_path):
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "executable", str(tmp_path / "Mamlaka.app" / "Contents" / "MacOS" / "Mamlaka"))
    assert store.data_folder() == tmp_path.resolve() / "Mamlaka-data"
    monkeypatch.setattr(sys, "executable", str(tmp_path / "Mamlaka.exe"))
    assert store.data_folder() == tmp_path.resolve() / "Mamlaka-data"
