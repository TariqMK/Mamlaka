"""Make every icon file, the README banner and the social card from the two SVG drawings in assets/icon.

Usage: uv run --no-project --with pyside6 --with pillow python assets/make_assets.py
mamlaka.svg is the drawing. mamlaka-small.svg has thicker lines and is used up to 32 pixels.
Writes mamlaka.png, .ico (Windows) and .icns (macOS), mamlaka/web/icon.png for the window on Linux,
assets/banner.png and assets/social-card.png. The text uses fonts of the system, so make them on macOS to keep the look.
"""
import os
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
from PIL import Image  # noqa: E402
from PySide6.QtCore import QPointF, QRectF, Qt  # noqa: E402
from PySide6.QtGui import QColor, QFont, QFontDatabase, QFontMetricsF, QGuiApplication, QImage, QPainter, QPainterPath, QPen  # noqa: E402
from PySide6.QtSvg import QSvgRenderer  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / "assets" / "icon"
WINDOWS = (16, 20, 24, 32, 40, 48, 64, 128, 256)
MAC = (16, 32, 64, 128, 256, 512, 1024)
MAC_TILE = 824 / 1024  # Apple leaves this much empty space around the tile.

NAME, TAGLINE, SYSTEMS = "Mamlaka", "Draw the empires of the world.", "Windows · macOS · Linux"
# The colours of the app, from mamlaka/web/style.css.
BACKGROUND, LINE, TEXT, QUIET = "#161616", "#333333", "#D4D0C8", "#9A968E"
SANS = ["Segoe UI", "Inter", "SF Pro Display", "Helvetica Neue", "Arial"]
MONO = ["Cascadia Mono", "Consolas", "SF Mono", "Menlo", "DejaVu Sans Mono"]
STAR = QRectF(180, 180, 664, 664)  # The tile has the colour of the background, so these pictures show only the star.


def draw(size, tile=1.0):
    drawing = QSvgRenderer(str(ICON / ("mamlaka-small.svg" if size <= 32 else "mamlaka.svg")))
    if not drawing.isValid():
        raise SystemExit("An SVG drawing cannot be read.")
    image = QImage(size, size, QImage.Format.Format_RGBA8888)
    image.fill(Qt.GlobalColor.transparent)
    painter = QPainter(image)
    painter.setRenderHint(QPainter.RenderHint.Antialiasing)
    edge = round(size * (1 - tile) / 2)
    drawing.render(painter, QRectF(edge, edge, size - 2 * edge, size - 2 * edge))
    painter.end()
    return Image.frombytes("RGBA", (size, size), bytes(image.constBits()), "raw", "RGBA", image.bytesPerLine())


def font(families, size, weight=QFont.Weight.Normal, spacing=100):
    installed = set(QFontDatabase.families())
    result = QFont()
    result.setFamilies([f for f in families if f in installed] or families)
    result.setPixelSize(size)
    result.setWeight(weight)
    result.setLetterSpacing(QFont.SpacingType.PercentageSpacing, spacing)
    return result


def star(painter, x, y, size):
    drawing = QSvgRenderer(str(ICON / "mamlaka.svg"))
    drawing.setViewBox(STAR)
    drawing.render(painter, QRectF(x, y, size, size))


def write(painter, text, style, colour, x, baseline):
    painter.setFont(style)
    painter.setPen(QColor(colour))
    painter.drawText(QPointF(x, baseline), text)


def picture(width, height, scale, background):
    image = QImage(width * scale, height * scale, QImage.Format.Format_ARGB32)
    image.fill(background)
    painter = QPainter(image)
    painter.setRenderHints(QPainter.RenderHint.Antialiasing | QPainter.RenderHint.TextAntialiasing)
    painter.scale(scale, scale)
    return image, painter


def banner():
    """1280 x 320, drawn at double size. The star and the text are centred as one group."""
    image, painter = picture(1280, 320, 2, Qt.GlobalColor.transparent)
    card = QPainterPath()
    card.addRoundedRect(QRectF(0.5, 0.5, 1279, 319), 24, 24)
    painter.fillPath(card, QColor(BACKGROUND))
    painter.setPen(QPen(QColor(LINE), 1))
    painter.drawPath(card)
    name, tagline = font(SANS, 96, QFont.Weight.DemiBold, 98), font(MONO, 24)
    big, small = QFontMetricsF(name), QFontMetricsF(tagline)
    size, gap = 176, 44
    left = (1280 - size - gap - max(big.horizontalAdvance(NAME), small.horizontalAdvance(TAGLINE))) / 2
    star(painter, left, (320 - size) / 2, size)
    height = big.capHeight() + 32 + small.xHeight()
    baseline = (320 - height) / 2 + big.capHeight()
    write(painter, NAME, name, TEXT, left + size + gap - 96 * 0.07, baseline)
    write(painter, TAGLINE, tagline, QUIET, left + size + gap, baseline + 32 + small.xHeight())
    painter.end()
    return image


def social_card():
    """1280 x 640, the same layout as all my projects. Everything stays 80 pixels inside the edges."""
    image, painter = picture(1280, 640, 1, QColor(BACKGROUND))
    name = font(SANS, 112, QFont.Weight.DemiBold, 98)
    metrics = QFontMetricsF(name)
    left = (1280 - 168 - 40 - metrics.horizontalAdvance(NAME)) / 2
    star(painter, left, 150, 168)
    write(painter, NAME, name, TEXT, left + 168 + 40 - 112 * 0.035, 150 + 84 + metrics.capHeight() / 2)
    for text, size, baseline in ((TAGLINE, 34, 420), (SYSTEMS, 24, 476)):
        style = font(MONO, size)
        write(painter, text, style, QUIET, (1280 - QFontMetricsF(style).horizontalAdvance(text)) / 2, baseline)
    painter.end()
    return image


def main():
    app = QGuiApplication([])  # noqa: F841 - Qt needs it for fonts.
    draw(1024).save(ICON / "mamlaka.png", optimize=True)
    draw(256).save(ROOT / "mamlaka" / "web" / "icon.png", optimize=True)
    windows = [draw(size) for size in WINDOWS]
    windows[-1].save(ICON / "mamlaka.ico", sizes=[(s, s) for s in WINDOWS], append_images=windows[:-1])
    mac = [draw(size, MAC_TILE) for size in MAC]
    mac[-1].save(ICON / "mamlaka.icns", append_images=mac[:-1])
    banner().save(str(ROOT / "assets" / "banner.png"))
    social_card().save(str(ROOT / "assets" / "social-card.png"))
    print("Wrote the icon files, the banner and the social card.")


if __name__ == "__main__":
    main()
