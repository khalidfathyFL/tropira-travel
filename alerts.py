"""Price alerts: saved searches re-checked on a timer, with Telegram / email notifications.

Uses only the standard library: SQLite for storage, urllib for Telegram, smtplib for email.
Settings come from environment variables (or a .env file next to this module):

    TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID           -> Telegram messages
    SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD,
    ALERT_EMAIL_TO                                  -> email
    ALERT_CHECK_HOURS (default 6)                   -> how often to re-check
"""

import json
import os
import smtplib
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
from contextlib import contextmanager
from dataclasses import asdict
from datetime import date, datetime
from email.message import EmailMessage
from pathlib import Path

import flights_service as fs

ROOT = Path(__file__).parent
# The desktop app points TROPIRA_DATA_DIR at %APPDATA%\TropiraTravel; otherwise data/ next to the code.
DATA_DIR = Path(os.getenv("TROPIRA_DATA_DIR") or ROOT / "data")
DB_PATH = DATA_DIR / "alerts.db"
_lock = threading.Lock()


# --------------------------------------------------------------------------- settings

def load_env(path: Path | None = None) -> None:
    """Minimal .env loader: KEY=VALUE lines; real environment variables win.

    Looks in the data folder first (desktop app), then next to the code.
    """
    if path is None:
        path = next((p for p in (DATA_DIR / ".env", ROOT / ".env") if p.exists()), None)
    if path is None or not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def channels() -> dict:
    return {
        "telegram": bool(os.getenv("TELEGRAM_BOT_TOKEN") and os.getenv("TELEGRAM_CHAT_ID")),
        "email": bool(os.getenv("SMTP_HOST") and os.getenv("ALERT_EMAIL_TO")),
        "check_hours": check_hours(),
        # Where the user puts their .env (shown in the setup help).
        "env_file": str(DATA_DIR / ".env") if os.getenv("TROPIRA_DATA_DIR") else None,
        "desktop": bool(os.getenv("TROPIRA_DATA_DIR")),
    }


def check_hours() -> float:
    try:
        return max(0.25, float(os.getenv("ALERT_CHECK_HOURS", "6")))
    except ValueError:
        return 6.0


# --------------------------------------------------------------------------- storage

def _db() -> sqlite3.Connection:
    DB_PATH.parent.mkdir(exist_ok=True)
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    con.executescript("""
        CREATE TABLE IF NOT EXISTS alerts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            created TEXT NOT NULL,
            params TEXT NOT NULL,
            target_price INTEGER,
            start_price INTEGER,
            last_price INTEGER,
            lowest_price INTEGER,
            last_checked TEXT,
            last_error TEXT,
            active INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS checks (
            alert_id INTEGER NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
            ts TEXT NOT NULL,
            price INTEGER
        );
    """)
    return con


@contextmanager
def _conn():
    """Commit on success, roll back on error, and always close (Windows keeps open files locked)."""
    con = _db()
    try:
        with con:
            yield con
    finally:
        con.close()


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def _search_from(params: dict) -> fs.Search:
    p = dict(params)
    p["depart"] = date.fromisoformat(p["depart"])
    p["return_date"] = date.fromisoformat(p["return_date"]) if p.get("return_date") else None
    return fs.Search(**p)


def _row(con: sqlite3.Connection, r: sqlite3.Row) -> dict:
    history = [x["price"] for x in con.execute(
        "SELECT price FROM checks WHERE alert_id=? AND price IS NOT NULL ORDER BY ts", (r["id"],))]
    params = json.loads(r["params"])
    return {
        "id": r["id"], "created": r["created"], "params": params,
        "target_price": r["target_price"], "start_price": r["start_price"],
        "last_price": r["last_price"], "lowest_price": r["lowest_price"],
        "last_checked": r["last_checked"], "last_error": r["last_error"],
        "expired": params["depart"] < date.today().isoformat(),
        "history": history[-60:],
    }


def list_alerts() -> list[dict]:
    with _lock, _conn() as con:
        return [_row(con, r) for r in con.execute("SELECT * FROM alerts WHERE active=1 ORDER BY id DESC")]


def create_alert(s: fs.Search, target_price: int | None) -> dict:
    params = asdict(s)
    params["depart"] = s.depart.isoformat()
    params["return_date"] = s.return_date.isoformat() if s.return_date else None
    price = fs.search_outbound(s)["cheapest"]  # usually a cache hit: the user just searched
    with _lock, _conn() as con:
        cur = con.execute(
            "INSERT INTO alerts (created, params, target_price, start_price, last_price, lowest_price, last_checked) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)",
            (_now(), json.dumps(params), target_price, price, price, price, _now()))
        con.execute("INSERT INTO checks VALUES (?, ?, ?)", (cur.lastrowid, _now(), price))
        return _row(con, con.execute("SELECT * FROM alerts WHERE id=?", (cur.lastrowid,)).fetchone())


def delete_alert(alert_id: int) -> bool:
    with _lock, _conn() as con:
        return con.execute("UPDATE alerts SET active=0 WHERE id=?", (alert_id,)).rowcount > 0


# --------------------------------------------------------------------------- checking

def check_alert(alert_id: int) -> dict | None:
    """Re-price one alert, store the result, and notify on a new low or a hit target."""
    with _lock, _conn() as con:
        r = con.execute("SELECT * FROM alerts WHERE id=? AND active=1", (alert_id,)).fetchone()
    if r is None:
        return None
    params = json.loads(r["params"])
    if params["depart"] < date.today().isoformat():
        with _lock, _conn() as con:
            return _row(con, r)

    price, error = None, None
    try:
        price = fs.search_outbound(_search_from(params))["cheapest"]
    except Exception:  # keep the alert; just record that this check failed
        error = "Google didn't respond"

    message = None
    if price is not None:
        lowest, target = r["lowest_price"], r["target_price"]
        if lowest is not None and price < lowest:
            message = _message(params, price, f"New lowest price, down from {_fmt(lowest, params)}.")
        elif target and price <= target and (r["last_price"] is None or r["last_price"] > target):
            message = _message(params, price, f"It's at or below your target of {_fmt(target, params)}.")

    with _lock, _conn() as con:
        con.execute("INSERT INTO checks VALUES (?, ?, ?)", (alert_id, _now(), price))
        con.execute(
            "UPDATE alerts SET last_checked=?, last_error=?, last_price=COALESCE(?, last_price), "
            "lowest_price=CASE WHEN ? IS NOT NULL AND (lowest_price IS NULL OR ? < lowest_price) THEN ? ELSE lowest_price END "
            "WHERE id=?",
            (_now(), error, price, price, price, price, alert_id))
        result = _row(con, con.execute("SELECT * FROM alerts WHERE id=?", (alert_id,)).fetchone())

    if message:
        notify(message)
    return result


def check_all() -> None:
    for a in list_alerts():
        if not a["expired"]:
            check_alert(a["id"])
            time.sleep(2)  # be gentle with Google between routes


def start_scheduler() -> None:
    """Background thread: re-check every alert every ALERT_CHECK_HOURS while the server runs."""
    def loop():
        while True:
            time.sleep(check_hours() * 3600)
            try:
                check_all()
            except Exception:
                pass  # never let one bad run stop future checks

    threading.Thread(target=loop, name="price-alerts", daemon=True).start()


# --------------------------------------------------------------------------- notifications

def _fmt(n: int, params: dict) -> str:
    return f"{params['currency']} {n:,}"


def _message(params: dict, price: int, reason: str) -> str:
    trip = f"{params['depart']}" + (f" to {params['return_date']}" if params.get("return_date") else " (one way)")
    link = (f"http://127.0.0.1:8000/?from={params['origin']}&to={params['destination']}&d={params['depart']}"
            + (f"&r={params['return_date']}" if params.get("return_date") else "") + f"&cur={params['currency']}")
    return (f"✈ Tropira Travel · price drop: {params['origin']} → {params['destination']}\n"
            f"{trip}\nNow {_fmt(price, params)}. {reason}\n{link}")


def notify(text: str) -> list[str]:
    """Send to every configured channel; returns the channels that succeeded."""
    sent = []
    token, chat = os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
    if token and chat:
        try:
            data = urllib.parse.urlencode({"chat_id": chat, "text": text}).encode()
            urllib.request.urlopen(f"https://api.telegram.org/bot{token}/sendMessage", data=data, timeout=15).read()
            sent.append("telegram")
        except Exception:
            pass
    if os.getenv("SMTP_HOST") and os.getenv("ALERT_EMAIL_TO"):
        try:
            msg = EmailMessage()
            msg["Subject"] = text.splitlines()[0]
            msg["From"] = os.getenv("SMTP_USER") or os.getenv("ALERT_EMAIL_TO")
            msg["To"] = os.getenv("ALERT_EMAIL_TO")
            msg.set_content(text)
            with smtplib.SMTP(os.getenv("SMTP_HOST"), int(os.getenv("SMTP_PORT", "587")), timeout=20) as smtp:
                smtp.starttls()
                if os.getenv("SMTP_USER"):
                    smtp.login(os.getenv("SMTP_USER"), os.getenv("SMTP_PASSWORD", ""))
                smtp.send_message(msg)
            sent.append("email")
        except Exception:
            pass
    return sent
