"""Checks the videos: the file, its frames and colours, and that Cancel and failures leave nothing."""
import errno
import gzip

import av
import pytest

from mamlaka import app
from mamlaka.video import Video

WIDTH, HEIGHT = 64, 36
RED, BLUE = bytes([181, 82, 59, 255]), bytes([143, 163, 196, 255])


def stored(red, green, blue):
    """A colour as HD video stores it (ITU-R BT.709): brightness, and its distance to blue and to red."""
    bright = 0.2126 * red + 0.7152 * green + 0.0722 * blue
    return [16 + bright * 219 / 255, 128 + (blue - bright) / 1.8556 * 224 / 255, 128 + (red - bright) / 1.5748 * 224 / 255]


def files(folder):
    return sorted(p.name for p in folder.iterdir())


@pytest.fixture
def api(tmp_path):
    class Window:
        answer = str(tmp_path / "Map.mp4")

        def create_file_dialog(self, *_, **options):
            self.asked = options
            return self.answer

    api = app.Api(tmp_path / "data")
    api._window = Window()
    return api


def test_the_video_has_every_frame_the_right_colours_and_plays_anywhere(tmp_path):
    path = tmp_path / "نقشہ.mp4"
    video = Video(path, WIDTH, HEIGHT, 30)
    video.add(RED * WIDTH * HEIGHT, 21)
    for _ in range(9):
        video.add(BLUE * WIDTH * HEIGHT)
    assert files(tmp_path)[0].startswith(".saving-") and not path.exists()
    video.finish()
    assert files(tmp_path) == ["نقشہ.mp4"]
    with av.open(str(path)) as file:
        stream = file.streams.video[0]
        frames = list(file.decode(stream))
        context = stream.codec_context
        assert (context.name, context.width, context.height, context.pix_fmt) == ("h264", WIDTH, HEIGHT, "yuv420p")
        assert (context.colorspace, context.color_primaries, context.color_trc, context.color_range) == (1, 1, 1, 1), "The colours are not named as BT.709"
    assert [round(f.time * 30) for f in frames] == list(range(30))
    for frame, colour in ((frames[0], RED), (frames[20], RED), (frames[-1], BLUE)):
        seen = [bytes(plane)[0] for plane in frame.planes]
        assert all(abs(a - b) <= 1 for a, b in zip(seen, stored(*colour[:3]))), (seen, stored(*colour[:3]))
    assert path.read_bytes().index(b"moov") < path.read_bytes().index(b"mdat"), "The start of the file must come first"


def test_cancel_and_failures_keep_the_old_file(tmp_path, monkeypatch):
    path = tmp_path / "Map.mp4"
    path.write_bytes(b"old")
    video = Video(path, WIDTH, HEIGHT, 30)
    video.add(RED * WIDTH * HEIGHT)
    video.cancel()
    video.cancel()  # Twice is no problem.
    with pytest.raises(ValueError):
        video.add(RED * WIDTH * HEIGHT)
    with pytest.raises(ValueError):
        video.finish()

    def full(*_):
        raise OSError(errno.ENOSPC, "No space left on device")

    video = Video(path, WIDTH, HEIGHT, 30)
    monkeypatch.setattr("mamlaka.video.put_in_place", full)
    with pytest.raises(OSError):
        video.finish()
    assert files(tmp_path) == ["Map.mp4"] and path.read_bytes() == b"old"


@pytest.mark.parametrize("size", [(63, 36), (0, 36), (64, 10000), ("64", 36)])
def test_an_impossible_size_is_refused(tmp_path, size):
    with pytest.raises(ValueError):
        Video(tmp_path / "Map.mp4", *size, 30)
    assert files(tmp_path) == []


def test_the_page_sends_frames_and_gets_the_file(api, tmp_path):
    client = app.create_server(api._add_frame).test_client()
    key = api.start_video("Map: 1450", WIDTH, HEIGHT, 30)["result"]
    assert api._window.asked["save_filename"].endswith(".mp4")
    frame = RED * WIDTH * HEIGHT
    assert client.post(f"/video/{key}?copies=3", data=frame).json == {"result": None}
    assert client.post(f"/video/{key}?packed", data=gzip.compress(frame)).json == {"result": None}
    for wrong in (frame, gzip.compress(frame[:-4]), gzip.compress(frame * 50), gzip.compress(frame)[:20]):
        assert "damaged" in client.post(f"/video/{key}?packed", data=wrong).json["error"]
    assert "stopped" in client.post("/video/other", data=frame).json["error"]
    assert "damaged" in client.post(f"/video/{key}", data=frame[:-4]).json["error"]
    assert api.finish_video("other")["error"]
    assert api.finish_video(key) == {"result": "Map.mp4"}
    assert client.post(f"/video/{key}", data=frame).json["error"]
    with av.open(str(tmp_path / "Map.mp4")) as file:
        assert len(list(file.decode(video=0))) == 4


def test_no_unfinished_file_stays(api, tmp_path):
    api._window.answer, answer = None, api._window.answer
    assert api.start_video("Map", WIDTH, HEIGHT, 30) == {"result": None}
    api._window.answer = answer
    first = api.start_video("Map", WIDTH, HEIGHT, 30)["result"]
    second = api.start_video("Map", WIDTH, HEIGHT, 30)["result"]  # The page was loaded again.
    assert len([f for f in files(tmp_path) if f.startswith(".saving-")]) == 1
    api.cancel_video(first)
    assert api._video, "An old key must not stop the new video"
    api.cancel_video(second)
    assert files(tmp_path) == []
    api.start_video("Map", WIDTH, HEIGHT, 30)
    api._stop_video()  # Closing the window does this.
    assert files(tmp_path) == []
