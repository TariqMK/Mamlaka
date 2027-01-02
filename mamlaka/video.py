"""Makes an MP4 video from the frames that the page draws."""
import os
import tempfile
import threading
import zlib
from fractions import Fraction
from pathlib import Path

from mamlaka.store import put_in_place

LARGEST = 4096  # Pixels on one side.


class Video:
    """One video file. It has a temporary name until it is complete, so a failure or Cancel leaves nothing."""

    def __init__(self, path, width, height, fps):
        import av  # Large, so it loads only for a video.

        if not all(isinstance(v, int) and 2 <= v <= LARGEST and v % 2 == 0 for v in (width, height)) or fps not in range(1, 121):
            raise ValueError("This size is not possible for a video.")
        self._av, self._lock, self._out = av, threading.Lock(), None
        self.path, self.frames, self._size = Path(path), 0, width * height * 4
        handle, self._temporary = tempfile.mkstemp(dir=self.path.parent, prefix=".saving-")
        os.close(handle)
        try:
            # "faststart" lets a video in the browser start before it is complete.
            self._out = av.open(self._temporary, "w", format="mp4", options={"movflags": "+faststart"})
            # The file must name the colours of HD video, or players show other colours.
            colours = "colorprim=bt709:transfer=bt709:colormatrix=bt709"
            self._stream = self._out.add_stream("libx264", rate=fps, options={"crf": "18", "preset": "medium", "x264-params": colours})
            context = self._stream.codec_context
            context.width, context.height, context.pix_fmt, context.time_base = width, height, "yuv420p", Fraction(1, fps)
            context.colorspace, context.color_range = self._colours()
        except BaseException:
            self.cancel()
            raise

    def _colours(self):
        from av.video.reformatter import ColorRange, Colorspace

        return Colorspace.ITU709, ColorRange.MPEG

    def add(self, pixels, copies=1, packed=False):
        """Add a picture (RGBA, line by line) for a number of frames. `packed` means that it is in gzip form."""
        with self._lock:
            if not self._out:
                raise ValueError("The video was stopped.")
            if packed:
                try:  # Never unpack more than one picture.
                    pixels = zlib.decompressobj(31).decompress(pixels, self._size + 1)
                except zlib.error:
                    pixels = b""
            if len(pixels) != self._size or not 1 <= copies <= 10000:
                raise ValueError("A frame of the video is damaged.")
            context, (space, levels) = self._stream.codec_context, self._colours()
            picture = self._av.VideoFrame(context.width, context.height, "rgba")
            picture.planes[0].update(pixels)
            picture = picture.reformat(format="yuv420p", dst_colorspace=space, dst_color_range=levels)
            for _ in range(copies):
                picture.pts, picture.time_base = self.frames, context.time_base
                self.frames += 1
                self._out.mux(self._stream.encode(picture))

    def finish(self):
        """Complete the file and give it its name."""
        with self._lock:
            if not self._out:
                raise ValueError("The video was stopped.")
            out = self._out
            try:
                out.mux(self._stream.encode())
                self._out = None
                out.close()
                put_in_place(self._temporary, self.path)
            except BaseException:
                self._remove(out)
                raise

    def cancel(self):
        with self._lock:
            out, self._out = self._out, None
            self._remove(out)

    def _remove(self, out):
        self._out = None
        try:
            if out:
                out.close()
        except Exception:  # The file goes away, so an unfinished end does not matter.
            pass
        Path(self._temporary).unlink(missing_ok=True)
