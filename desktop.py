"""Tropira Travel desktop app: runs the API locally and shows the UI in a native window (WebView2).

Run:   .venv\Scripts\python desktop.py
Build: build_desktop.bat  ->  dist\Tropira Travel\Tropira Travel.exe
"""

import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

APP_NAME = "Tropira Travel"
APP_VERSION = "1.1"
DATA_DIR = Path(os.getenv("APPDATA") or Path.home()) / "TropiraTravel"
DATA_DIR.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("TROPIRA_DATA_DIR", str(DATA_DIR))

import uvicorn  # noqa: E402  (after TROPIRA_DATA_DIR is set)
import webview  # noqa: E402

import main  # noqa: E402


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _serve(port: int) -> None:
    config = uvicorn.Config(main.app, host="127.0.0.1", port=port, log_level="warning", log_config=None)
    uvicorn.Server(config).run()


def _wait_until_up(url: str, timeout: float = 30) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url + "api/health", timeout=2):
                return True
        except OSError:
            time.sleep(0.2)
    return False


def run() -> None:
    port = _free_port()
    url = f"http://127.0.0.1:{port}/"
    threading.Thread(target=_serve, args=(port,), name="api", daemon=True).start()
    if not _wait_until_up(url):
        sys.exit("Tropira Travel couldn't start its local server.")

    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True  # booking links open in the normal browser
    webview.create_window(
        APP_NAME, url,
        width=1320, height=880, min_size=(980, 640),
        background_color="#111418", text_select=True,
    )
    # Persist settings (theme, currency) between runs.
    webview.start(private_mode=False, storage_path=str(DATA_DIR / "webview"))


if __name__ == "__main__":
    run()
