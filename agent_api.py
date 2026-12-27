"""Agent tools for the desktop app: settings, customers (CRM), quotes, destination info, updates.

Everything except destination info is refused in PUBLIC_MODE: the public website has no logins,
so customer data and settings must never be reachable there.
"""

import os
import re
import subprocess
import tempfile
import threading
import urllib.request
import json
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

import alerts
import db
import destination_service as dest

router = APIRouter()
REPO = "khalidfathyFL/tropira-travel"
SETTING_KEYS = {
    "MONGODB_URI": "secret", "TELEGRAM_BOT_TOKEN": "secret", "TELEGRAM_CHAT_ID": "plain",
    "SMTP_HOST": "plain", "SMTP_PORT": "plain", "SMTP_USER": "plain", "SMTP_PASSWORD": "secret",
    "ALERT_EMAIL_TO": "plain", "ALERT_CHECK_HOURS": "plain", "DEFAULT_MARGIN_PCT": "plain",
}


def _public() -> bool:
    return os.getenv("PUBLIC_MODE", "1" if os.getenv("VERCEL") == "1" else "0") == "1"


def _agent_only() -> None:
    if _public():
        raise HTTPException(403, "This is only available in the Tropira Travel desktop app.")


def _env_path() -> Path:
    return db.data_dir() / ".env" if os.getenv("TROPIRA_DATA_DIR") else Path(__file__).parent / ".env"


# --------------------------------------------------------------------------- settings

@router.get("/api/settings")
def get_settings():
    _agent_only()
    s = db.store()
    shown = {}
    for k, kind in SETTING_KEYS.items():
        v = os.getenv(k, "")
        shown[k] = ("••••" + v[-4:] if v else "") if kind == "secret" else v
    return {"values": shown, "storage": s.kind, "storage_error": getattr(s, "error", None), "env_file": str(_env_path())}


class SettingsIn(BaseModel):
    values: dict[str, str]


@router.post("/api/settings")
def save_settings(body: SettingsIn):
    _agent_only()
    unknown = set(body.values) - set(SETTING_KEYS)
    if unknown:
        raise HTTPException(400, f"Unknown settings: {', '.join(sorted(unknown))}")
    if any("\n" in v or "\r" in v for v in body.values.values()):
        raise HTTPException(400, "Settings can't contain line breaks.")
    uri = body.values.get("MONGODB_URI")
    if uri and not uri.startswith("••••"):
        if not re.match(r"^mongodb(\+srv)?://", uri):
            raise HTTPException(400, "The MongoDB connection string must start with mongodb:// or mongodb+srv://")
        problem = db.test_uri(uri)
        if problem:
            raise HTTPException(400, f"Couldn't connect to MongoDB: {problem}")
    path = _env_path()
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    current = {l.split("=", 1)[0].strip(): l for l in lines if "=" in l and not l.lstrip().startswith("#")}
    for k, v in body.values.items():
        if v.startswith("••••"):
            continue  # unchanged secret
        current[k] = f"{k}={v}"
        os.environ[k] = v
        if not v:
            os.environ.pop(k, None)
    others = [l for l in lines if "=" not in l or l.lstrip().startswith("#")]
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(others + sorted(current.values())) + "\n", encoding="utf-8")
    db.reset()
    return get_settings()


# --------------------------------------------------------------------------- customers

class CustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    phone: str = Field("", max_length=40)
    email: str = Field("", max_length=120)
    nationality: str = Field("", max_length=60)
    notes: str = Field("", max_length=2000)


@router.get("/api/customers")
def list_customers(q: str | None = Query(None, max_length=80)):
    _agent_only()
    s = db.store()
    customers = s.find("customers", text=q)
    quotes = s.find("quotes")
    counts = {}
    for qt in quotes:
        counts[qt.get("customer_id")] = counts.get(qt.get("customer_id"), 0) + 1
    for c in customers:
        c["quotes"] = counts.get(c["id"], 0)
    return {"customers": customers, "storage": s.kind}


@router.post("/api/customers")
def create_customer(body: CustomerIn):
    _agent_only()
    return db.store().save("customers", db.new_doc("customers", body.model_dump()))


@router.get("/api/customers/{cid}")
def get_customer(cid: str):
    _agent_only()
    s = db.store()
    c = s.get("customers", cid)
    if not c:
        raise HTTPException(404, "Customer not found.")
    return {**c, "quote_list": s.find("quotes", where={"customer_id": cid})}


@router.put("/api/customers/{cid}")
def update_customer(cid: str, body: CustomerIn):
    _agent_only()
    s = db.store()
    c = s.get("customers", cid)
    if not c:
        raise HTTPException(404, "Customer not found.")
    return s.save("customers", db.touch(c, body.model_dump()))


@router.delete("/api/customers/{cid}")
def delete_customer(cid: str):
    _agent_only()
    if not db.store().delete("customers", cid):
        raise HTTPException(404, "Customer not found.")
    return {"ok": True}


# --------------------------------------------------------------------------- quotes

class QuoteItem(BaseModel):
    type: Literal["flight", "hotel", "transfer", "other"] = "other"
    title: str = Field(min_length=1, max_length=200)
    details: str = Field("", max_length=1000)
    cost: float = Field(0, ge=0)          # what Tropira pays, per unit
    qty: float = Field(1, gt=0, le=999)
    margin_pct: float | None = Field(None, ge=0, le=500)   # overrides the quote margin when set


class QuoteIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    customer_id: str | None = Field(None, max_length=40)
    customer_name: str = Field("", max_length=120)
    currency: str = Field("EGP", pattern=r"^[A-Z]{3}$")
    margin_pct: float = Field(10, ge=0, le=500)
    items: list[QuoteItem] = Field(default_factory=list, max_length=50)
    valid_until: date | None = None
    notes: str = Field("", max_length=3000)
    status: Literal["draft", "sent", "accepted", "declined"] = "draft"
    trip: dict | None = None  # trip snapshot for reference (flights, hotel, transfer)


def _totals(q: dict) -> dict:
    cost = sell = 0.0
    for it in q["items"]:
        m = it["margin_pct"] if it.get("margin_pct") is not None else q["margin_pct"]
        c = it["cost"] * it["qty"]
        cost += c
        sell += round(c * (1 + m / 100))
    return {"total_cost": round(cost), "total_sell": round(sell), "profit": round(sell - cost)}


@router.get("/api/quotes")
def list_quotes(customer_id: str | None = Query(None, max_length=40), q: str | None = Query(None, max_length=80)):
    _agent_only()
    where = {"customer_id": customer_id} if customer_id else None
    return {"quotes": db.store().find("quotes", where=where, text=q)}


@router.post("/api/quotes")
def create_quote(body: QuoteIn):
    _agent_only()
    data = body.model_dump(mode="json")
    data["number"] = "TQ-" + date.today().strftime("%y%m") + "-" + os.urandom(2).hex().upper()
    return db.store().save("quotes", db.new_doc("quotes", {**data, **_totals(data)}))


@router.get("/api/quotes/{qid}")
def get_quote(qid: str):
    _agent_only()
    q = db.store().get("quotes", qid)
    if not q:
        raise HTTPException(404, "Quote not found.")
    return q


@router.put("/api/quotes/{qid}")
def update_quote(qid: str, body: QuoteIn):
    _agent_only()
    s = db.store()
    q = s.get("quotes", qid)
    if not q:
        raise HTTPException(404, "Quote not found.")
    data = body.model_dump(mode="json")
    return s.save("quotes", db.touch(q, {**data, **_totals(data)}))


@router.delete("/api/quotes/{qid}")
def delete_quote(qid: str):
    _agent_only()
    if not db.store().delete("quotes", qid):
        raise HTTPException(404, "Quote not found.")
    return {"ok": True}


# --------------------------------------------------------------------------- destination info

@router.get("/api/destination")
def destination(
    city: str = Query(..., min_length=2, max_length=80),
    start: date = Query(...),
    end: date | None = None,
    currency: str = Query("EGP", pattern=r"^[A-Za-z]{3}$"),
):
    """Weather for the dates, country facts, exchange rate and links to official entry rules."""
    try:
        return dest.info(city, start, end or start, currency.upper())
    except ValueError as e:
        raise HTTPException(404, str(e)) from e
    except Exception as e:
        raise HTTPException(502, "Couldn't load destination info right now.") from e


# --------------------------------------------------------------------------- auto-update

def _version_tuple(v: str) -> tuple:
    return tuple(int(x) for x in re.findall(r"\d+", v)[:3]) or (0,)


@router.get("/api/update")
def check_update():
    """Newest release on GitHub vs this app's version (desktop only)."""
    _agent_only()
    current = os.getenv("TROPIRA_APP_VERSION")
    if not current:
        return {"available": False, "reason": "not the desktop app"}
    try:
        req = urllib.request.Request(f"https://api.github.com/repos/{REPO}/releases/latest",
                                     headers={"Accept": "application/vnd.github+json", "User-Agent": "TropiraTravel"})
        with urllib.request.urlopen(req, timeout=8) as r:
            rel = json.loads(r.read().decode("utf-8"))
    except Exception:
        return {"available": False, "current": current, "reason": "no release info"}
    latest = rel.get("tag_name", "")
    asset = next((a for a in rel.get("assets", [])
                  if a["name"].lower().endswith(".exe") and "setup" in a["name"].lower() and "full" not in a["name"].lower()), None)
    return {
        "available": bool(asset) and _version_tuple(latest) > _version_tuple(current),
        "current": current, "latest": latest.lstrip("v"), "notes": (rel.get("body") or "")[:1500],
        "page": rel.get("html_url"), "asset": asset["browser_download_url"] if asset else None,
    }


class UpdateIn(BaseModel):
    asset: str


@router.post("/api/update/install")
def install_update(body: UpdateIn):
    """Download the release installer and run it silently; the installer restarts the app."""
    _agent_only()
    prefix = f"https://github.com/{REPO}/releases/download/"
    if not body.asset.startswith(prefix) or not body.asset.lower().endswith(".exe"):
        raise HTTPException(400, "Updates can only come from Tropira Travel's GitHub releases.")
    target = Path(tempfile.gettempdir()) / "TropiraUpdate" / body.asset.rsplit("/", 1)[-1]
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        req = urllib.request.Request(body.asset, headers={"User-Agent": "TropiraTravel"})
        with urllib.request.urlopen(req, timeout=120) as r, open(target, "wb") as f:
            while chunk := r.read(1 << 20):
                f.write(chunk)
    except Exception as e:
        raise HTTPException(502, "Couldn't download the update. Try again later.") from e
    if target.stat().st_size < 1_000_000:
        raise HTTPException(502, "The downloaded update looks incomplete.")
    subprocess.Popen([str(target), "/SILENT", "/SP-", "/NOCANCEL", "/CLOSEAPPLICATIONS"], close_fds=True)
    threading.Timer(2.0, lambda: os._exit(0)).start()  # let the installer replace our files
    return {"ok": True}
