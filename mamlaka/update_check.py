"""Asks GitHub for the newest release of Mamlaka.

It runs only when the user selects the version number. It sends one request to api.github.com.
Nothing is downloaded, installed or kept.
"""
import json
import logging
import re
import ssl
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from http.client import HTTPException

from mamlaka.system import REPOSITORY

LATEST_URL = f"https://api.github.com/repos/{REPOSITORY}/releases/latest"
RELEASES_PAGE = f"https://github.com/{REPOSITORY}/releases"
TIMEOUT = 10
UNREADABLE = "GitHub sent an answer Mamlaka can't read. Try again later."

log = logging.getLogger("mamlaka.update")


class UpdateError(Exception):
    """The message is ready for the user."""


def parse_version(text):
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", str(text).strip(), re.ASCII)
    return tuple(map(int, match.groups())) if match else None


def is_newer(latest, current):
    a, b = parse_version(latest), parse_version(current)
    return bool(a and b and a > b)


@dataclass(frozen=True)
class UpdateInfo:
    current: str
    latest: str
    url: str
    notes: str

    @property
    def branch_build(self):
        return bool(re.fullmatch(r"v?\d+\.\d+\.\d+-[a-z0-9-]+\.\d+", self.current))

    @property
    def dev_build(self):
        return not self.branch_build and parse_version(self.current) is None

    @property
    def newer(self):
        return is_newer(self.latest, self.current)


def summary(info):
    """The headline and the detail for the dialog."""
    running = f"You are running {info.current}. The latest release is {info.latest}."
    if info.dev_build:
        return "This is a development build.", running
    if info.branch_build:
        return "This is a test build.", running
    if info.newer:
        return f"Mamlaka {info.latest} is available.", f"You have {info.current}. Open the release page to download the new version."
    return "Mamlaka is up to date.", f"{info.latest} is the latest release."


def parse_release(data, current):
    tag = data.get("tag_name") if isinstance(data, dict) else None
    if not isinstance(tag, str) or not parse_version(tag):
        raise UpdateError(UNREADABLE)
    url, notes = data.get("html_url"), data.get("body")
    safe = isinstance(url, str) and url.startswith("https://")
    return UpdateInfo(current, tag.strip(), url if safe else RELEASES_PAGE, notes.strip() if isinstance(notes, str) else "")


def ssl_context():
    """Checks certificates with the verifier of the system.

    Python's own check misses root certificates that Windows has not downloaded yet,
    and a built macOS app has no certificate file at all.
    """
    try:
        import truststore
    except ImportError:  # Python 3.9, which only a run from source can have. This check is as strict.
        return ssl.create_default_context()
    return truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)


def check(current):
    """Ask GitHub. This waits for the answer, so never call it on the thread of the window."""
    request = urllib.request.Request(LATEST_URL, headers={"User-Agent": f"Mamlaka/{current.lstrip('v')}", "Accept": "application/vnd.github+json"})
    started = time.monotonic()
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT, context=ssl_context()) as answer:
            data = json.loads(answer.read().decode("utf-8"))
        info = parse_release(data, current)
    except urllib.error.HTTPError as error:
        problem = {
            404: "No Mamlaka releases are published yet.",
            403: "GitHub limits how often it can be checked. Try again in an hour.",
            429: "GitHub limits how often it can be checked. Try again in an hour.",
        }.get(error.code, f"GitHub answered with error {error.code}. Try again later.")
    except ValueError:
        problem = UNREADABLE
    except UpdateError as error:
        problem = str(error)
    except (OSError, HTTPException) as error:
        problem = f"Can't reach GitHub: {getattr(error, 'reason', None) or error}. Check the internet connection."
    else:
        log.info("Asked api.github.com for the latest release in %.1f s. %s", time.monotonic() - started, summary(info)[0])
        return info
    log.warning("Asked api.github.com for the latest release in %.1f s. %s", time.monotonic() - started, problem)
    raise UpdateError(problem)
