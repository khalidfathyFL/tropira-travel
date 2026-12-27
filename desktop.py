r"""Tropira Travel desktop app: runs the API locally and shows the UI in a native window (WebView2).

Run:   .venv\Scripts\python desktop.py
Build: build_desktop.bat  ->  dist\Tropira Travel\Tropira Travel.exe
"""

import ctypes
import os
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

APP_NAME = "Tropira Travel"
APP_VERSION = "1.3"
DATA_DIR = Path(os.getenv("APPDATA") or Path.home()) / "TropiraTravel"
DATA_DIR.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("TROPIRA_DATA_DIR", str(DATA_DIR))
os.environ.setdefault("TROPIRA_APP_VERSION", APP_VERSION)  # used by the update check

WEBVIEW2_DOWNLOAD = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
WEBVIEW2_CLIENT = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
WEBVIEW2_KEYS = [
    ("HKLM", r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients" + "\\" + WEBVIEW2_CLIENT),
    ("HKLM", r"SOFTWARE\Microsoft\EdgeUpdate\Clients" + "\\" + WEBVIEW2_CLIENT),
    ("HKCU", r"Software\Microsoft\EdgeUpdate\Clients" + "\\" + WEBVIEW2_CLIENT),
]


# ---------------------------------------------------------------- WebView2 runtime

def webview2_installed() -> bool:
    """True when the Microsoft Edge WebView2 Runtime is installed (machine- or user-wide)."""
    if sys.platform != "win32":
        return True
    import winreg
    for hive, path in WEBVIEW2_KEYS:
        root = winreg.HKEY_LOCAL_MACHINE if hive == "HKLM" else winreg.HKEY_CURRENT_USER
        try:
            with winreg.OpenKey(root, path) as key:
                version, _ = winreg.QueryValueEx(key, "pv")
                if version and version != "0.0.0.0":
                    return True
        except OSError:
            continue
    return False


def _message(text: str, error: bool = False) -> None:
    flags = 0x10 if error else 0x40  # MB_ICONERROR / MB_ICONINFORMATION
    ctypes.windll.user32.MessageBoxW(None, text, APP_NAME, flags)


def ensure_webview2() -> bool:
    """Install the WebView2 Runtime with the bundled Microsoft bootstrapper if it's missing."""
    if webview2_installed():
        return True
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).parent))
    candidates = (base / "MicrosoftEdgeWebview2Setup.exe", base / "vendor" / "MicrosoftEdgeWebview2Setup.exe")
    setup = next((p for p in candidates if p.exists()), None)
    if setup is None:
        _message("Tropira Travel needs the Microsoft Edge WebView2 Runtime.\n\n"
                 f"Download it from {WEBVIEW2_DOWNLOAD} and open the app again.", error=True)
        return False
    _message("Tropira Travel needs the Microsoft Edge WebView2 Runtime, a free Microsoft component.\n\n"
             "It will be installed now. This takes about a minute and needs an internet connection.")
    try:
        subprocess.run([str(setup), "/silent", "/install"], check=False, timeout=600)
    except (OSError, subprocess.SubprocessError):
        pass
    if webview2_installed():
        return True
    _message("WebView2 couldn't be installed automatically.\n\n"
             f"Please install it from {WEBVIEW2_DOWNLOAD} and open Tropira Travel again.", error=True)
    return False


# ---------------------------------------------------------------- local server

def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _serve(port: int) -> None:
    import uvicorn

    import main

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
    if not ensure_webview2():
        sys.exit(1)
    port = _free_port()
    url = f"http://127.0.0.1:{port}/"
    threading.Thread(target=_serve, args=(port,), name="api", daemon=True).start()
    if not _wait_until_up(url):
        _message("Tropira Travel couldn't start. Please close it and try again.", error=True)
        sys.exit(1)

    import webview

    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True  # booking links open in the normal browser
    webview.create_window(
        f"{APP_NAME} {APP_VERSION}", url,
        width=1320, height=880, min_size=(980, 640),
        background_color="#111418", text_select=True,
    )
    # Persist settings (theme, currency, saved trips) between runs.
    webview.start(private_mode=False, storage_path=str(DATA_DIR / "webview"))


if __name__ == "__main__":
    run()
