"""Take the README pictures: open the real app, draw three invented empires and save what the window shows.
Also save a short video with the app, for the moving picture in the README and the preview on the website.

Usage: uv run --python 3.12 --no-project --with "pywebview[pyside6]" --with flask --with send2trash --with truststore --with "av>=15.1,<16" --with pillow python assets/make_screenshots.py [output folder]
Works on Windows, macOS and Linux. Qt draws the page out of sight, so there is no title bar, and nothing else on
the screen can be in the picture. The buttons use the font of the system, so retake all pictures on one system.
Everything in them is invented. The project goes in a temporary folder, never in the real data folder.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from pathlib import Path

WIDTH, HEIGHT, SCALE = 1120, 800, 2  # Below 721, the cards of the dates are smaller.
GIF_WIDTH, GIF_EVERY = 840, 3  # One of every 3 frames of the video, so 10 each second.
os.environ.update(QT_API="pyside6", QT_QPA_PLATFORM="offscreen", QT_SCALE_FACTOR=str(SCALE))
# A window out of sight cannot use the graphics card. With it, every picture is empty.
os.environ.update(QT_QUICK_BACKEND="software", QTWEBENGINE_CHROMIUM_FLAGS="--disable-gpu")
ROOT = Path(__file__).resolve().parent.parent
SCREENSHOTS = ROOT / "assets" / "screenshots"
sys.path.insert(0, str(ROOT))

import av  # noqa: E402
import webview  # noqa: E402
from PIL import Image  # noqa: E402
from PySide6.QtCore import QTimer  # noqa: E402
from webview.platforms.qt import BrowserView  # noqa: E402

from mamlaka import app  # noqa: E402

# One point (longitude, latitude) in each country. The Country tool adds the country around it.
EMPIRES = """[
  { name: 'Amber Crown', dates: '1480 to 1610', urdu: 'عنبری سلطنت',
    core: [[-4, 40], [-8, 39.5], [10, 51], [8, 47], [14.5, 47.5], [12.5, 42.8], [14.8, 46.1], [16.3, 45.6]], vassal: [[3, 28], [9.5, 34.5]] },
  { name: 'Straits Sultanate', dates: '1453 to 1720', urdu: 'آبنائے سلطنت',
    core: [[33, 39], [22, 39.5], [25, 42.7], [25, 45.8], [38, 35], [35.9, 33.9], [43.5, 33], [36.5, 31]], vassal: [[30, 27]] },
  { name: 'Steppe League', dates: '1502 to 1650', urdu: 'میدانی سلطنت',
    core: [[19, 52], [24, 55.3], [28, 53.5], [31, 49], [28.5, 47.2]], dispute: [[25, 45.8]] },
]"""

# The land on each date, by country. Each date starts as a copy of the one before.
DATES = """[
  [1480, { e1: ['Spain', 'Portugal', 'Italy'], e2: ['Turkey', 'Syria', 'Lebanon'], e3: ['Ukraine', 'Belarus'] }],
  [1530, { e1: ['Switzerland', 'Austria', 'Slovenia', 'Croatia', 'Tunisia'], e2: ['Greece', 'Bulgaria', 'Iraq', 'Jordan', 'Israel', 'Palestine'], e3: ['Poland', 'Lithuania', 'Moldova'] }],
  [1575, { e1: ['Germany', 'Algeria'], e2: ['Romania', 'Egypt', 'Moldova'], e3: ['Latvia'] }],
  [1610, { e1: [], e2: ['Croatia', 'Slovenia', 'Tunisia'], e3: ['Romania', 'Moldova', 'Germany'] }],
]"""

HELPERS = """
const $ = (q) => document.querySelector(q), m = window.mamlaka, stage = $('#stage');
const click = (q) => { const e = $(q); if (!e) throw new Error(`There is no ${q}`); e.click(); };
const set = (q, value) => { $(q).value = value; $(q).dispatchEvent(new Event('change', { bubbles: true })); };
const tool = (key) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
const pick = (i) => document.querySelectorAll('#empire-list .pick')[i].click();
const empires = """ + EMPIRES + """;
"""

# The steps before each picture, in order. Each one starts where the last one ended.
VIEWS = {
    "empires": """
      stage.setPointerCapture = () => {};
      const add = ([lon, lat]) => {
        const [x, y] = m.toScreen([lon * 1e5, lat * 1e5]), box = stage.getBoundingClientRect();
        const before = m.state.doc.map;
        stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: x + box.left, clientY: y + box.top, button: 0, detail: 1, pointerId: 1 }));
        if (m.state.doc.map === before) throw new Error(`No land was added at ${lon}, ${lat}`);
      };
      set('#title', 'Three crowns');
      empires.forEach((e, i) => {
        if (i) click('#new-empire');
        set('#e-name', e.name); set('#e-dates', e.dates);
        tool('c');
        click('[data-control=core]'); e.core.forEach(add);
        if (e.vassal) { click('[data-control=vassal]'); e.vassal.forEach(add); click('[data-control=core]'); }
        if (e.dispute) { click('[data-mode=dispute]'); e.dispute.forEach(add); click('[data-mode=take]'); }
      });
      m.chooseCrop('16:9');
      tool('v'); pick(m.state.doc.empires.findIndex((e) => e.name === empires[0].name));""",
    "dates": """
      window.undated = m.state.doc;
      const { addDate, settleDates } = m.dates, { addLand, emptyMap } = m.planar;
      const rings = (name) => { const c = m.countries.find((x) => x.name === name); if (!c) throw new Error(`There is no country ${name}`); return c.rings; };
      const ids = m.state.doc.empires.map((e) => e.id).sort();
      const { page } = m.state.doc;
      // The map starts before some of these empires, so their own years would look wrong here.
      let doc = { ...m.state.doc, map: emptyMap(), empires: m.state.doc.empires.map((e) => ({ ...e, dates: '' })), page: { ...page, crop: { ...page.crop, at: [16, 41], width: 172 } } };
      for (const [year, land] of """ + DATES + """) {
        if (doc.dates.length) doc = addDate(settleDates(doc), { year });
        ['e1', 'e2', 'e3'].forEach((e, i) => { for (const name of land[e]) doc = { ...doc, map: addLand(doc.map, rings(name), { empire: ids[i], mode: 'take', control: 'core' }) }; });
        if (!doc.dates.length) doc = addDate(doc, { year });
      }
      m.setDoc(settleDates(doc)); m.goToDate(2); m.fit();""",
    "finished-map": """
      m.setDoc(window.undated); m.fit();
      click('#tab-map'); document.querySelectorAll('.theme > button')[1].click();
      set('#m-title', 'Three crowns'); set('#m-subtitle', 'An invented world, around 1550');
      tool('k');""",
    "detailed-map": """
      const { page } = m.state.doc;
      m.setDoc({ ...m.state.doc, page: { ...page, title: 'The Straits', subtitle: '', places: { ...page.places, credit: 'bottom' }, crop: { ...page.crop, at: [27, 37.9], width: 42 } } });
      m.fit();
      for (let i = 0; i < 100 && !m.near(); i++) await new Promise((r) => setTimeout(r, 100));
      if (!m.near()) throw new Error('The detailed map did not appear');""",
    "urdu-map": """
      click('#crop-fit'); click('#tab-empires');
      for (const e of empires) {
        pick(m.state.doc.empires.findIndex((x) => x.name === e.name));
        set('#e-name', e.urdu); set('#e-dates', '');
      }
      click('#tab-map'); set('#m-title', 'تین سلطنتیں'); set('#m-subtitle', ''); set('#m-words', 'ur');
      set('[data-place=title]', 'top-right'); set('[data-place=legend]', 'bottom-right'); set('[data-place=credit]', 'bottom-left');
      tool('k');""",
}


# Made while the dates are open. The choices in the Export window are the ones that a user has.
VIDEO = """
      await m.openExport(); click('[data-export=video]'); set('#video-speed', '2'); click('#export-save-video');
      const began = Date.now(), status = () => $('#status').textContent;
      while (!status().startsWith('Saved') && Date.now() - began < 240000) {
        if (/not saved|cancelled/.test(status())) throw new Error(status());
        await new Promise((r) => setTimeout(r, 200));
      }
      if (!status().startsWith('Saved')) throw new Error('The video did not finish');"""


def newest_release():
    """The newest release tag, such as v1.2.0, or None before the first release."""
    tags = subprocess.run(["git", "tag", "--list", "v*", "--sort=-version:refname"], cwd=ROOT, capture_output=True, text=True, check=True)
    return next((t for t in tags.stdout.split() if "-" not in t), None)


def wait(window, test, what, seconds=30):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if window.evaluate_js(test):
            return
        time.sleep(0.1)
    raise TimeoutError(f"{what} did not finish.")


def picture(window):
    """What the page shows, without the window around it. Qt must do this in its own thread."""
    view, done, result = BrowserView.instances[window.uid].webview, threading.Event(), []
    QTimer.singleShot(0, view, lambda: (result.append(view.grab().toImage()), done.set()))
    if not done.wait(20):
        raise TimeoutError("Qt did not draw the picture.")
    size = result[0].width(), result[0].height()
    if size != (WIDTH * SCALE, HEIGHT * SCALE):
        raise ValueError(f"The picture is {size[0]} x {size[1]} pixels, not {WIDTH * SCALE} x {HEIGHT * SCALE}.")
    image = result[0]
    colours = {image.pixel(x, y) for x in range(0, size[0], 40) for y in range(0, size[1], 40)}
    if len(colours) < 10:
        raise ValueError("The picture is empty.")
    return image


def run_steps(window, name, steps, seconds=30):
    window.evaluate_js(f"window.step = null; (async () => {{ {HELPERS} {steps} }})().then(() => {{ window.step = 'ok'; }}, (e) => {{ window.step = String(e); }}); null")
    wait(window, "window.step", name, seconds)
    said = window.evaluate_js("window.step")
    if said != "ok":
        raise RuntimeError(f"{name}: {said}")


def moving_picture(video, gif, still):
    """Make the README's moving picture, and the picture that the website shows before the video starts."""
    with av.open(str(video)) as file:
        rate = file.streams.video[0].average_rate
        frames = [f.to_image() for i, f in enumerate(file.decode(video=0)) if i % GIF_EVERY == 0]
    frames[0].save(still, quality=85)
    small = [f.resize((GIF_WIDTH, round(f.height * GIF_WIDTH / f.width)), Image.Resampling.LANCZOS) for f in frames]
    # One set of colours for every frame, from the first and the last, so that still parts do not flicker.
    both = Image.new("RGB", (GIF_WIDTH, small[0].height * 2))
    both.paste(small[0], (0, 0))
    both.paste(small[-1], (0, small[0].height))
    colours = both.quantize(128)
    plain = [f.quantize(palette=colours, dither=Image.Dither.NONE) for f in small]
    plain[0].save(gif, save_all=True, append_images=plain[1:], duration=round(1000 * GIF_EVERY / rate), loop=0, optimize=True)


def take(window, out, release, folder):
    if not window.events.loaded.wait(30):
        raise TimeoutError("The page did not load.")
    wait(window, "!!(window.mamlaka && window.mamlaka.library.status().ready && document.querySelector('#version').textContent)", "The start")
    window.resize(WIDTH, HEIGHT)
    wait(window, f"innerWidth === {WIDTH} && innerHeight === {HEIGHT} && devicePixelRatio === {SCALE}", "The change of size")
    if not release:
        window.evaluate_js("document.querySelector('#version').style.display = 'none'; null")
    window.evaluate_js("window.mamlaka.fit(); null")
    images = {}
    for name, steps in VIEWS.items():
        run_steps(window, name, steps)
        wait(window, "!window.mamlaka.library.status().dirty", "The save")
        # No button may look selected by the keyboard, and the last message must be gone.
        window.evaluate_js("document.activeElement?.blur(); document.querySelector('#status').textContent = ''; null")
        time.sleep(1)
        images[name] = picture(window)
        if any(images[name] == other for key, other in images.items() if key != name):
            raise ValueError(f"{name} is the same as another picture.")
        if name == "dates":
            window._js_api._choose = lambda *_, **__: folder / "play.mp4"  # No save dialog.
            run_steps(window, "The video", VIDEO, 250)
            moving_picture(folder / "play.mp4", folder / "play.gif", folder / "play.jpg")
    # Only now, so that a problem never leaves a mix of old and new pictures.
    out.mkdir(parents=True, exist_ok=True)
    for name, image in images.items():
        if not image.save(str(out / f"{name}.png")):
            raise OSError(f"{name}.png could not be written.")
    own = out != SCREENSHOTS
    for name, place in (("play.gif", ROOT / "assets" / "gifs"), ("play.mp4", ROOT / "docs"), ("play.jpg", ROOT / "docs")):
        place = out if own else place
        place.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(folder / name, place / name)
    print(f"Wrote {len(images)} pictures, a video and a moving picture. Screenshots: {out}. Version: {release or 'hidden, because there is no release yet'}.")


def main():
    out = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else SCREENSHOTS
    release = newest_release()
    app.VERSION = release or app.VERSION
    folder = Path(tempfile.mkdtemp(prefix="mamlaka-pictures-"))
    window = app.create_window(folder)

    def run():
        code = 0
        try:
            take(window, out, release, folder)
        except Exception:
            traceback.print_exc()
            print("No pictures were changed.", file=sys.stderr)
            code = 1
        shutil.rmtree(folder, ignore_errors=True)
        sys.stdout.flush()
        os._exit(code)

    threading.Thread(target=run, daemon=True).start()
    webview.start(gui="qt")


if __name__ == "__main__":
    main()
