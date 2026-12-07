#!/usr/bin/env python3
"""
Kana Keiko — Optional Local Desktop Launcher (Linux / macOS / Windows)
Copyright (C) 2026 Francisco de los Ríos
SPDX-License-Identifier: GPL-3.0-only

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU General Public License as published by
the Free Software Foundation, version 3 of the License.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU General Public License for more details.

You should have received a copy of the GNU General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

Zero external dependencies (Python 3 standard library only).

Runs a loopback HTTP server on 127.0.0.1, persists progress to ./data/kana_progress.json,
and opens Kana Keiko in a standalone browser app window (or your default browser).

Usage:
    python3 launcher.py             # Launch desktop window
    python3 launcher.py --no-browser # Run local server only (prints URL)
    python3 launcher.py --selftest   # Automated self-test and exit
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import pathlib
import platform
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import webbrowser

ROOT_DIR = pathlib.Path(__file__).resolve().parent
DATA_DIR = ROOT_DIR / "data"
STATE_FILE = DATA_DIR / "kana_progress.json"
STATE_LOCK = threading.Lock()

last_activity = time.monotonic()
ever_connected = False
stop_event = threading.Event()
close_timer: threading.Timer | None = None
close_lock = threading.Lock()


def read_state() -> bytes:
    with STATE_LOCK:
        try:
            if STATE_FILE.is_file():
                return STATE_FILE.read_bytes()
        except OSError:
            pass
    return b"{}"


def write_state(payload: bytes) -> bool:
    if not payload or len(payload) > 1024 * 1024:
        return False
    try:
        json.loads(payload.decode("utf-8"))
    except Exception:
        return False
    with STATE_LOCK:
        try:
            DATA_DIR.mkdir(parents=True, exist_ok=True)
            tmp = STATE_FILE.with_suffix(".json.tmp")
            tmp.write_bytes(payload)
            os.replace(tmp, STATE_FILE)
            return True
        except OSError:
            return False


class KanaHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return  # Keep terminal clean

    def _touch(self, is_close: bool = False) -> None:
        global last_activity, ever_connected, close_timer
        ever_connected = True
        last_activity = time.monotonic()
        if not is_close:
            with close_lock:
                if close_timer is not None:
                    close_timer.cancel()
                    close_timer = None

    def _send_bytes(self, code: int, content_type: str, body: bytes) -> None:
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        self._touch()
        if path == "/api/state":
            self._send_bytes(200, "application/json; charset=utf-8", read_state())
            return
        if path.startswith("/data/"):
            self._send_bytes(403, "text/plain", b"Forbidden")
            return
        super().do_GET()

    def do_POST(self) -> None:  # noqa: N802
        global close_timer
        path = self.path.split("?", 1)[0]
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(min(length, 1024 * 1024)) if length > 0 else b""

        if path == "/api/state":
            self._touch()
            ok = write_state(body)
            self._send_bytes(200 if ok else 400, "application/json", b'{"ok":true}' if ok else b'{"ok":false}')
        elif path == "/api/ping":
            self._touch()
            self._send_bytes(204, "text/plain", b"")
        elif path == "/api/close":
            self._touch(is_close=True)
            self._send_bytes(204, "text/plain", b"")
            with close_lock:
                if close_timer is not None:
                    close_timer.cancel()
                close_timer = threading.Timer(1.6, stop_event.set)
                close_timer.daemon = True
                close_timer.start()
        else:
            self._send_bytes(404, "text/plain", b"Not Found")


def find_chromium_browser() -> str | None:
    system = platform.system()
    if system == "Windows":
        candidates = [
            os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"),
            os.path.expandvars(r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"),
            os.path.expandvars(r"%ProgramFiles%\Google\Chrome\Application\chrome.exe"),
            os.path.expandvars(r"%LocalAppData%\Google\Chrome\Application\chrome.exe"),
        ]
        for c in candidates:
            if os.path.isfile(c):
                return c
    elif system == "Darwin":
        candidates = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
        for c in candidates:
            if os.path.isfile(c):
                return c
    else:
        for name in ("chromium", "chromium-browser", "google-chrome", "microsoft-edge", "brave-browser"):
            found = shutil.which(name)
            if found:
                return found
    return None


def launch_browser(url: str) -> subprocess.Popen | None:
    exe = find_chromium_browser()
    if exe:
        profile_dir = os.path.join(tempfile.gettempdir(), "kana-keiko-profile")
        os.makedirs(profile_dir, exist_ok=True)
        cmd = [
            exe,
            f"--app={url}",
            f"--user-data-dir={profile_dir}",
            "--window-size=1240,860",
            "--no-first-run",
            "--no-default-browser-check",
        ]
        try:
            return subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            pass
    webbrowser.open(url)
    return None


def run_selftest(url: str) -> int:
    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        for path, expected in [
            ("", "Kana Keiko"),
            ("js/i18n.js", "KANA_I18N"),
            ("js/data.js", "HIRAGANA_DATA"),
            ("js/app.js", "speakKana"),
            ("css/styles.css", "--font-kana"),
            ("api/state", "{"),
        ]:
            with opener.open(url + path, timeout=5) as r:
                body = r.read().decode("utf-8", errors="ignore")
                assert r.status == 200 and expected in body, f"Failed check on /{path}"
        with opener.open(url + "audio/a.mp3", timeout=5) as r:
            assert r.status == 200 and len(r.read()) > 1000
        return 0
    except Exception as exc:
        print(f"Self-test failed: {exc}", file=sys.stderr)
        return 1


def main() -> int:
    args = set(sys.argv[1:])
    handler = functools.partial(KanaHandler, directory=str(ROOT_DIR))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    url = f"http://127.0.0.1:{port}/"

    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()

    if "--selftest" in args:
        code = run_selftest(url)
        server.shutdown()
        return code

    if "--no-browser" in args:
        print(f"Kana Keiko running at {url} (press Ctrl+C to stop)")
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            server.shutdown()
            return 0

    proc = launch_browser(url)
    start_time = time.monotonic()
    try:
        while not stop_event.is_set():
            time.sleep(0.5)
            now = time.monotonic()
            exited = proc is None or proc.poll() is not None
            if ever_connected:
                if (exited and now - last_activity > 8) or (now - last_activity > 25):
                    break
            else:
                if (exited and now - start_time > 15) or (now - start_time > 45):
                    break
    except KeyboardInterrupt:
        pass
    finally:
        server.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
