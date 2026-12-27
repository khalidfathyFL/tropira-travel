"""HTTP API + web page. Run: start.bat  (or: uvicorn main:app --reload)"""

import logging
import os
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import alerts
import flights_service as fs
import hotels_service as hs
import transfers_service as ts
from agent_api import router as agent_router

ROOT = Path(__file__).parent
log = logging.getLogger("tropira")

# Read .env before any setting below is evaluated.
alerts.load_env()


def _env_list(name: str, default: str) -> list[str]:
    return [x.strip() for x in os.getenv(name, default).split(",") if x.strip()]


# Vercel sets VERCEL=1: run as the public site there without extra configuration.
ON_VERCEL = os.getenv("VERCEL") == "1"
# PUBLIC_MODE=1 turns price alerts off: there are no user accounts, so alerts would be shared by everyone.
PUBLIC_MODE = os.getenv("PUBLIC_MODE", "1" if ON_VERCEL else "0") == "1"


@asynccontextmanager
async def lifespan(_: FastAPI):
    if not PUBLIC_MODE:
        alerts.start_scheduler()
    yield


app = FastAPI(title="Tropira Travel", lifespan=lifespan)
# Only answer to expected host names (blocks DNS-rebinding attacks on the local app).
app.add_middleware(TrustedHostMiddleware,
                   allowed_hosts=_env_list("ALLOWED_HOSTS", "*" if ON_VERCEL else "127.0.0.1,localhost"))
# Cross-origin access is opt-in: the GitHub Pages site is listed in the hosting config.
if _env_list("ALLOWED_ORIGINS", ""):
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_env_list("ALLOWED_ORIGINS", ""),
        allow_methods=["GET", "POST", "DELETE"],
        allow_headers=["Content-Type"],
    )


def _alerts_enabled() -> None:
    if PUBLIC_MODE:
        raise HTTPException(403, "Price alerts are only available when you run Tropira Travel yourself.")


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
app.include_router(agent_router)


def search_params(
    origin: str = Query(..., pattern=r"^[A-Za-z]{3}$", description="IATA code, e.g. CAI"),
    destination: str = Query(..., pattern=r"^[A-Za-z]{3}$", description="IATA code, e.g. DXB"),
    depart: date = Query(..., description="YYYY-MM-DD"),
    return_date: date | None = Query(None, description="YYYY-MM-DD; omit for one-way"),
    adults: int = Query(1, ge=0, le=9),
    children: int = Query(0, ge=0, le=8),
    infants_in_seat: int = Query(0, ge=0, le=4),
    infants_on_lap: int = Query(0, ge=0, le=4),
    seat: Literal["economy", "premium-economy", "business", "first"] = "economy",
    max_stops: int | None = Query(None, ge=0, le=2),
    currency: str = Query("USD", pattern=r"^[A-Za-z]{3}$"),
    carry_on_bags: int = Query(0, ge=0, le=1),
    checked_bags: int = Query(0, ge=0, le=2),
    exclude_basic_economy: bool = False,
    origin_extra: str | None = Query(None, pattern=r"^[A-Za-z]{3}(,[A-Za-z]{3}){0,3}$", description="Nearby origin airports"),
    destination_extra: str | None = Query(None, pattern=r"^[A-Za-z]{3}(,[A-Za-z]{3}){0,3}$", description="Nearby destination airports"),
) -> fs.Search:
    if origin.upper() == destination.upper():
        raise HTTPException(400, "Origin and destination must be different.")
    if depart < date.today():
        raise HTTPException(400, "Departure date can't be in the past.")
    if return_date and return_date < depart:
        raise HTTPException(400, "Return date must be on or after the departure date.")
    if adults + children + infants_in_seat + infants_on_lap > 9:
        raise HTTPException(400, "Up to 9 passengers per search.")
    if adults == 0:
        raise HTTPException(400, "At least one adult is required.")
    if infants_on_lap > adults:
        raise HTTPException(400, "Each lap infant needs an adult.")
    return fs.Search(
        origin.upper(), destination.upper(), depart, return_date,
        adults, children, infants_in_seat, infants_on_lap, seat, max_stops, currency.upper(),
        carry_on_bags, checked_bags, exclude_basic_economy,
        extra_from=tuple(x.upper() for x in origin_extra.split(",")) if origin_extra else (),
        extra_to=tuple(x.upper() for x in destination_extra.split(",")) if destination_extra else (),
    )


def _run(fn, *args):
    try:
        return fn(*args)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    except Exception as e:  # blocked, Google page changed, network
        log.warning("upstream call %s failed: %s", getattr(fn, "__name__", fn), type(e).__name__)
        raise HTTPException(502, "Couldn't reach Google. Try again in a moment.") from e


@app.get("/", include_in_schema=False)
def home():
    return FileResponse(ROOT / "index.html")


@app.get("/api/flights")
def departing(s: fs.Search = Depends(search_params)):
    """Departing flights. Round-trip prices are the cheapest total for the whole trip."""
    res = _run(fs.search_outbound, s)
    if not s.return_date:
        for f in res["flights"]:
            f["booking_url"] = fs.booking_url(s, fs.Segment.decode_many(f["id"]))
    return res


@app.get("/api/dates")
def flexible_dates(
    s: fs.Search = Depends(search_params),
    days: int = Query(3, ge=1, le=7, description="Days either side of the departure date"),
):
    """Cheapest price for each departure date within ±days (same trip length), honouring max_stops."""
    return {"dates": _run(fs.cheapest_by_date, s, days)}


@app.get("/api/returns")
def returning(
    s: fs.Search = Depends(search_params),
    outbound: str = Query(..., description="Chosen outbound flight id from /api/flights"),
):
    """Return flights that pair with the chosen outbound flight."""
    if not s.return_date:
        raise HTTPException(400, "return_date is required for return flights.")
    try:
        chosen = fs.Segment.decode_many(outbound)
    except ValueError as e:
        raise HTTPException(400, str(e)) from e
    return _run(fs.search_return, s, chosen)


# --------------------------------------------------------------------------- price alerts

IATA = r"^[A-Za-z]{3}$"


class AlertIn(BaseModel):
    origin: str = Field(pattern=IATA)
    destination: str = Field(pattern=IATA)
    depart: date
    return_date: date | None = None
    adults: int = Field(1, ge=1, le=9)
    children: int = Field(0, ge=0, le=8)
    infants_in_seat: int = Field(0, ge=0, le=4)
    infants_on_lap: int = Field(0, ge=0, le=4)
    seat: Literal["economy", "premium-economy", "business", "first"] = "economy"
    currency: str = Field("USD", pattern=IATA)
    carry_on_bags: int = Field(0, ge=0, le=1)
    checked_bags: int = Field(0, ge=0, le=2)
    exclude_basic_economy: bool = False
    max_stops: int | None = Field(None, ge=0, le=2)
    target_price: int | None = Field(None, ge=1)


@app.get("/api/alerts")
def list_alerts():
    _alerts_enabled()
    return {"alerts": alerts.list_alerts(), "channels": alerts.channels()}


@app.post("/api/alerts")
def create_alert(body: AlertIn):
    _alerts_enabled()
    fields = body.model_dump(exclude={"target_price"})
    s = search_params(**fields)  # same validation as a normal search
    return _run(alerts.create_alert, s, body.target_price)


@app.post("/api/alerts/{alert_id}/check")
def check_alert(alert_id: int):
    _alerts_enabled()
    res = _run(alerts.check_alert, alert_id)
    if res is None:
        raise HTTPException(404, "Alert not found.")
    return res


@app.delete("/api/alerts/{alert_id}")
def delete_alert(alert_id: int):
    _alerts_enabled()
    if not alerts.delete_alert(alert_id):
        raise HTTPException(404, "Alert not found.")
    return {"ok": True}


@app.post("/api/alerts/test")
def test_notification():
    _alerts_enabled()
    sent = alerts.notify("✈ Tropira Travel: test message. Price alerts will arrive here.")
    if not sent:
        raise HTTPException(400, "No notification channel worked. Check the Telegram or email settings in .env.")
    return {"sent": sent}


# --------------------------------------------------------------------------- hotels

def _stay_dates(check_in: date, check_out: date) -> None:
    if check_in < date.today():
        raise HTTPException(400, "Check-in can't be in the past.")
    if check_out <= check_in:
        raise HTTPException(400, "Check-out must be after check-in.")
    if (check_out - check_in).days > 30:
        raise HTTPException(400, "Stays are limited to 30 nights.")


@app.get("/api/hotels")
def hotels(
    city: str = Query(..., min_length=2, max_length=80),
    check_in: date = Query(...),
    check_out: date = Query(...),
    adults: int = Query(1, ge=1, le=9),
    children: int = Query(0, ge=0, le=8),
    currency: str = Query("USD", pattern=r"^[A-Za-z]{3}$"),
    sort: Literal["relevance", "price", "rating", "reviews"] = "relevance",
    stars: str | None = Query(None, pattern=r"^[1-5](,[1-5])*$", description="e.g. 4,5"),
    min_rating: Literal["3.5", "4.0", "4.5"] | None = None,
    free_cancellation: bool = False,
    batch: int = Query(0, ge=0, le=20, description="0 = first page; pass next_batch for more"),
):
    """Hotels in a city for the stay dates; prices are per night with a total for the stay.
    Each call returns one batch (~20); `next_batch` fetches more, or is null when done."""
    _stay_dates(check_in, check_out)
    star_list = sorted({int(x) for x in stars.split(",")}) if stars else None
    return _run(hs.search, city, check_in, check_out, adults, children, currency.upper(), sort,
                star_list, float(min_rating) if min_rating else None, free_cancellation, batch)


@app.get("/api/hotels/detail")
def hotel_detail(
    key: str = Query(..., min_length=8, max_length=300, pattern=r"^[A-Za-z0-9_\-=]+$"),
    check_in: date = Query(...),
    check_out: date = Query(...),
    currency: str = Query("USD", pattern=r"^[A-Za-z]{3}$"),
):
    """Address, phone and booking sites (with prices and links) for one hotel."""
    _stay_dates(check_in, check_out)
    return _run(hs.details, key, check_in, check_out, currency.upper())


@app.get("/api/health", include_in_schema=False)
def health():
    return {"ok": True, "public": PUBLIC_MODE}


# --------------------------------------------------------------------------- transfers

@app.get("/api/transfer")
def transfer(
    airport: str = Query(..., min_length=3, max_length=120, description="e.g. Dubai International Airport"),
    destination: str = Query(..., min_length=2, max_length=200, description="Hotel name and city, or an address"),
    dest_lat: float | None = Query(None, ge=-90, le=90),
    dest_lng: float | None = Query(None, ge=-180, le=180),
    passengers: int = Query(1, ge=1, le=30),
    bags: int = Query(1, ge=0, le=40),
):
    """Driving distance and time from an airport to a destination, plus vehicle suggestions."""
    return _run(ts.plan, airport, destination, dest_lat, dest_lng, passengers, bags)


@app.get("/api/places")
def place_search(
    q: str = Query(..., min_length=3, max_length=120),
    near_lat: float | None = Query(None, ge=-90, le=90),
    near_lng: float | None = Query(None, ge=-180, le=180),
):
    """Type-ahead search for hotels, addresses and landmarks (OpenStreetMap / Photon)."""
    return {"places": _run(ts.places, q, near_lat, near_lng)}


@app.get("/api/reverse")
def place_at(lat: float = Query(..., ge=-90, le=90), lng: float = Query(..., ge=-180, le=180)):
    """The place name at a map point."""
    return _run(ts.reverse, lat, lng)
