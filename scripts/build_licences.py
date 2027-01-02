"""Write mamlaka/web/licences.txt: the licence of every library, font and icon set in the app.

Usage: python scripts/build_licences.py
Needs `npm install`, Python 3.10 or later and the Python packages. Python packages differ for each system, so run this
again in each build.
"""
import re
import sys
import sysconfig
from importlib import metadata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "mamlaka" / "web"
NODE = ROOT / "node_modules"


def python_packages(name="flask", found=None):
    """The package and everything that it needs on this system."""
    found = {} if found is None else found
    key = re.sub(r"[-_.]+", "-", name).lower()
    if key in found:
        return found
    try:
        package = metadata.distribution(name)
    except metadata.PackageNotFoundError:
        return found  # For another system or Python version.
    found[key] = package
    for need in package.requires or []:
        if "extra ==" not in need:
            python_packages(re.match(r"[\w.-]+", need).group(), found)
    return found


def licence_of(package):
    files = [f for f in package.files or [] if re.search(r"(licen[cs]e|copying|notice)[^/]*$", str(f), re.I) and not str(f).endswith((".py", ".pyc"))]
    texts = [f.locate().read_text(encoding="utf-8", errors="replace").strip() for f in files]
    info = package.metadata
    named = info.get("License-Expression") or info.get("License") or ", ".join(c.split(" :: ")[-1] for c in info.get_all("Classifier") or [] if c.startswith("License"))
    return "\n\n".join(texts) or f"Licence: {named or 'UNKNOWN'}"


def python_licence():
    """Python is inside each built app. The place of its licence differs for each system."""
    for folder in (sysconfig.get_path("stdlib"), sys.base_prefix):
        file = Path(folder) / "LICENSE.txt"
        if file.exists():
            return file.read_text(encoding="utf-8", errors="replace")
    return f"Licence: Python Software Foundation License, https://docs.python.org/3/license.html\n\n{sys.copyright}"


# The wheel of PyAV has these libraries inside, but not their licences.
VIDEO = """FFmpeg 7.1: GNU Lesser General Public License, version 3 or later. https://ffmpeg.org
x264 and x265: GNU General Public License, version 2 or later. https://www.videolan.org/developers/x264.html and https://www.x265.org
GMP: GNU Lesser General Public License, version 3 or later. https://gmplib.org
LAME and TwoLAME: GNU Lesser General Public License, version 2 or later. https://lame.sourceforge.io and https://www.twolame.org
SRT: Mozilla Public License 2.0. https://github.com/Haivision/srt
OpenCORE AMR: Apache License 2.0. https://sourceforge.net/projects/opencore-amr
libaom, dav1d and OpenH264: BSD 2-Clause License. https://aomedia.org, https://www.videolan.org/projects/dav1d.html and https://www.openh264.org
libvpx, libwebp, SVT-AV1, Opus, Ogg, Vorbis and Speex: BSD 3-Clause License. https://www.webmproject.org, https://gitlab.com/AOMediaCodec/SVT-AV1 and https://xiph.org

The source code of these libraries, and the scripts that build them, are at
https://github.com/PyAV-Org/pyav-ffmpeg/releases/tag/7.1.1-6

Mamlaka uses them under the GNU General Public License, version 3:

"""


def main():
    parts = [(f"{n} (map drawing)", (NODE / n / "LICENSE").read_text(encoding="utf-8")) for n in ("d3-array", "d3-geo", "d3-geo-projection", "internmap")]
    parts.append(("HarfBuzz and harfbuzzjs (text shapes)", (WEB / "vendor/harfbuzz/LICENSE").read_text(encoding="utf-8")))
    parts.append(("bidi-js (text direction)", (WEB / "vendor/bidi-LICENSE.txt").read_text(encoding="utf-8")))
    parts.append(("Lucide (icons)", (WEB / "vendor/lucide-LICENSE.txt").read_text(encoding="utf-8")))
    for file in sorted((WEB / "fonts").glob("OFL-*.txt")):
        parts.append((f"{file.stem[4:]} (font)", file.read_text(encoding="utf-8")))
    parts.append((f"Python {sys.version.split()[0]}", python_licence()))
    packages = {}
    for name in ("flask", "pywebview", "send2trash", "truststore", "av", "QtPy", "PyQt6", "PyQt6-WebEngine"):  # Qt is only in the Linux app.
        python_packages(name, packages)
    missing = {"flask", "pywebview", "send2trash", "truststore", "av"} - packages.keys()
    if missing:
        sys.exit(f"Nothing was written. Not installed here: {', '.join(sorted(missing))}")
    parts += [(f"{p.metadata['Name']} {p.version} (Python)", licence_of(p)) for _, p in sorted(packages.items())]
    parts.append(("FFmpeg and the other video libraries in PyAV", VIDEO + (ROOT / "LICENSE").read_text(encoding="utf-8")))
    line = "=" * 72
    text = "Mamlaka is free software under the GNU General Public License, version 3 or later.\nIt uses the work of the projects below. The map data is from Natural Earth (public domain).\n"
    text += "".join(f"\n{line}\n{name}\n{line}\n\n{body.strip()}\n" for name, body in parts)
    (WEB / "licences.txt").write_text(text, encoding="utf-8")
    unknown = [name for name, body in parts if "UNKNOWN" in body]
    print(f"{len(parts)} licences. Unknown: {unknown or 'none'}")
    return bool(unknown)


if __name__ == "__main__":
    sys.exit(main())
