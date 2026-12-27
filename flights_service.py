"""Google Flights search built on fast-flights.

fast-flights builds the query and fetches the page. This module adds what the
library lacks for a Google Flights style flow:
  * choosing an outbound flight and loading the return flights that pair with it
  * richer parsing: flight numbers, layovers, legroom, total duration, price insights
  * retries and a short in-memory cache
"""

import json
import os
import re
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from datetime import date, timedelta

from fast_flights import FlightQuery, FlightsNotFound, Passengers, Query, create_query, fetch_flights_html
from fast_flights.integrations import BrightData
from primp import Client
from selectolax.lexbor import LexborHTMLParser

CACHE_TTL_SECONDS = 600
RETRIES = 3
LOGO_URL = "https://www.gstatic.com/flights/airline_logos/70px/{}.png"


# --------------------------------------------------------------------------- query

@dataclass
class Segment:
    """One flown segment, enough for Google to identify a chosen flight."""

    origin: str
    date: str  # YYYY-MM-DD
    destination: str
    airline: str  # IATA airline code, e.g. EK
    number: str  # flight number without the airline code, e.g. 926

    _PATTERN = re.compile(r"^[A-Z]{3}\|\d{4}-\d{2}-\d{2}\|[A-Z]{3}\|[A-Z0-9]{2}\|[A-Z0-9]{1,5}$")

    def encode(self) -> str:
        return "|".join((self.origin, self.date, self.destination, self.airline, self.number))

    @classmethod
    def decode_many(cls, text: str) -> list["Segment"]:
        """Parse 'CAI|2027-02-15|DXB|EK|926;...' as sent by the page."""
        parts = [p for p in text.upper().split(";") if p]
        if not parts or not all(cls._PATTERN.match(p) for p in parts):
            raise ValueError("invalid flight selection")
        return [cls(*p.split("|")) for p in parts]


def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        b, n = n & 0x7F, n >> 7
        out.append(b | 0x80 if n else b)
        if not n:
            return bytes(out)


def _field(num: int, payload: bytes) -> bytes:
    """Length-delimited protobuf field."""
    return _varint(num << 3 | 2) + _varint(len(payload)) + payload


@dataclass(repr=False)
class SelectionQuery(Query):
    """A fast-flights Query that can also carry chosen flights.

    Google encodes a chosen flight as repeated field 4 inside that leg's
    FlightData message. fast-flights' schema has no such field, so we append
    the raw bytes to each serialised FlightData (protobuf field order is free).
    """

    selections: list[list[Segment]] = field(default_factory=list)
    # Nearby airports: Google treats repeated from/to airport fields (13/14) as "any of these".
    extra_from: tuple = ()
    extra_to: tuple = ()

    def to_bytes(self) -> bytes:
        info = self.pb()
        legs = list(info.data)
        del info.data[:]
        out = b""
        for i, leg in enumerate(legs):
            raw = leg.SerializeToString()
            starts, ends = (self.extra_from, self.extra_to) if i == 0 else (self.extra_to, self.extra_from)
            for code in starts:
                raw += _field(13, _field(2, code.encode()))
            for code in ends:
                raw += _field(14, _field(2, code.encode()))
            for s in self.selections[i] if i < len(self.selections) else []:
                raw += _field(4, b"".join((
                    _field(1, s.origin.encode()), _field(2, s.date.encode()),
                    _field(3, s.destination.encode()), _field(5, s.airline.encode()),
                    _field(6, s.number.encode()),
                )))
            out += _field(3, raw)
        return out + info.SerializeToString()


@dataclass
class Search:
    origin: str
    destination: str
    depart: date
    return_date: date | None = None
    adults: int = 1
    children: int = 0
    infants_in_seat: int = 0
    infants_on_lap: int = 0
    seat: str = "economy"
    max_stops: int | None = None
    currency: str = "USD"
    carry_on_bags: int = 0
    checked_bags: int = 0
    exclude_basic_economy: bool = False
    language: str = "en"
    extra_from: tuple = ()
    extra_to: tuple = ()

    def query(self, selections: list[list[Segment]] | None = None) -> SelectionQuery:
        legs = [FlightQuery(date=self.depart, from_airport=self.origin, to_airport=self.destination)]
        if self.return_date:
            legs.append(FlightQuery(date=self.return_date, from_airport=self.destination, to_airport=self.origin))
        base = create_query(
            flights=legs,
            seat=self.seat,
            trip="round-trip" if self.return_date else "one-way",
            passengers=Passengers(
                adults=self.adults, children=self.children,
                infants_in_seat=self.infants_in_seat, infants_on_lap=self.infants_on_lap,
            ),
            max_stops=self.max_stops,
            language=self.language,
            currency=self.currency,
            carry_on_bags=self.carry_on_bags,
            checked_bags=self.checked_bags,
            exclude_basic_economy=self.exclude_basic_economy,
        )
        return SelectionQuery(**base.__dict__, selections=selections or [],
                              extra_from=tuple(self.extra_from), extra_to=tuple(self.extra_to))


# --------------------------------------------------------------------------- fetch

_cache: dict[str, tuple[float, list]] = {}

FLIGHTS_URL = "https://www.google.com/travel/flights"
# Pre-accepted consent cookie (same value the fli project uses): EU/EEA and some cloud IPs
# otherwise get a consent page or a page without results. Override with GOOGLE_SOCS_COOKIE.
SOCS_COOKIE = os.getenv(
    "GOOGLE_SOCS_COOKIE",
    "CAISNQgQEitib3FfaWRlbnRpdHlmcm9udGVuZHVpc2VydmVyXzIwMjQwMzE3LjA5X3AwGgJlbiADGgYIgLC_rwY",
)


def _fetch_html(q: "SelectionQuery", integration) -> str:
    """Fetch the Google Flights page; uses fast-flights' integration (e.g. Bright Data) when configured."""
    if integration is not None:
        return fetch_flights_html(q, proxy=os.getenv("FLIGHTS_PROXY"), fetch_integration=integration)
    client = Client(
        impersonate="chrome_145", impersonate_os="macos", referer=True, cookie_store=True,
        proxy=os.getenv("FLIGHTS_PROXY"), cookies={"SOCS": SOCS_COOKIE} if SOCS_COOKIE else None,
    )
    params = q.params()
    # Country for Google's point of sale. Unset = Google decides from the visitor's IP (best locally);
    # cloud hosts default to US because their IPs carry no useful location.
    country = os.getenv("GOOGLE_COUNTRY") or ("US" if os.getenv("VERCEL") == "1" else "")
    if country:
        params["gl"] = country
    return client.get(FLIGHTS_URL, params=params).text


def _fetch_payload(q: SelectionQuery) -> list:
    """Fetch the page and return Google's raw results array, with retries and caching."""
    key = f"{q.to_str()}|{q.currency}|{q.language}"
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < CACHE_TTL_SECONDS:
        return hit[1]

    integration = BrightData() if os.getenv("BRIGHT_DATA_API_KEY") else None
    last_error: Exception | None = None
    for attempt in range(RETRIES):
        try:
            html = _fetch_html(q, integration)
            script = next(
                (s for s in LexborHTMLParser(html).css("script") if s.attributes.get("class") == "ds:1"),
                None,
            )
            if script is None:
                raise RuntimeError("Google returned a page without results")
            data = script.text().split("data:", 1)[1].rsplit(",", 1)[0]
            if data.endswith("errorHasStatus: true"):
                raise FlightsNotFound()
            payload = json.loads(data)
            _cache[key] = (time.time(), payload)
            return payload
        except FlightsNotFound:
            raise
        except Exception as e:  # blocked, partial page, network hiccup
            last_error = e
            time.sleep(0.6 * (attempt + 1))
    raise RuntimeError(f"Google Flights did not respond properly ({last_error})")


# --------------------------------------------------------------------------- parse

def _hm(value) -> str:
    v = [*(value or []), None, None]
    return f"{v[0] or 0:02d}:{v[1] or 0:02d}"


def _ymd(value) -> str:
    y, m, d = value
    return f"{y:04d}-{m:02d}-{d:02d}"


def _at(i, items, default=None):
    return items[i] if isinstance(items, list) and len(items) > i and items[i] is not None else default


def _parse_itinerary(row: list, best: bool) -> dict | None:
    f = row[0]
    fare = _at(0, row[1], [])
    price = _at(1, fare)
    if price is None:
        return None

    legs = []
    for s in f[2]:
        code = _at(22, s, [])
        legs.append({
            "from": s[3], "from_name": s[4], "to": s[6], "to_name": s[5],
            "departure": f"{_ymd(s[20])}T{_hm(s[8])}",
            "arrival": f"{_ymd(s[21])}T{_hm(s[10])}",
            "minutes": s[11],
            "airline": _at(0, code, ""), "airline_name": _at(3, code, ""),
            "flight_number": f"{_at(0, code, '')} {_at(1, code, '')}".strip(),
            "plane": _at(17, s, ""),
            "legroom": _at(14, s, ""),
        })

    layovers = [
        {"minutes": l[0], "airport": l[1], "airport_name": _at(4, l, ""), "city": _at(5, l, "")}
        for l in (_at(13, f, []) or [])
    ]
    extras = _at(22, f, [])
    co2, typical = _at(7, extras), _at(8, extras)

    selection = [
        Segment(l["from"], l["departure"][:10], l["to"], l["airline"], l["flight_number"].split(" ")[-1])
        for l in legs
    ]
    return {
        "id": ";".join(s.encode() for s in selection),
        "best": best,
        "price": price,
        "airline_code": f[0],
        "airlines": f[1],
        "logo": LOGO_URL.format(f[0]) if f[0] and len(f[0]) == 2 else None,
        "departure": legs[0]["departure"],
        "arrival": legs[-1]["arrival"],
        "minutes": _at(9, f) or sum(l["minutes"] for l in legs),
        "stops": len(legs) - 1,
        "layovers": layovers,
        "co2_kg": round(co2 / 1000) if co2 else None,
        "co2_vs_typical_pct": round((co2 - typical) * 100 / typical) if co2 and typical else None,
        "legs": legs,
    }


def _parse_insights(payload: list, cheapest: int | None) -> dict | None:
    p = _at(5, payload)
    if not p:
        return None
    low, high = _at(1, _at(4, p, [])), _at(1, _at(5, p, []))
    if not (low and high):
        return None
    level = None
    if cheapest is not None:
        level = "low" if cheapest < low else "high" if cheapest > high else "typical"
    history = [pt[1] for pt in (_at(0, _at(10, p, [])) or []) if isinstance(pt, list) and len(pt) > 1]
    return {"typical_low": low, "typical_high": high, "level": level, "history": history[-60:]}


def _results(payload: list) -> dict:
    flights, seen = [], set()
    for idx, best in ((2, True), (3, False)):
        section = _at(idx, payload)
        for row in (_at(0, section) or []):
            item = _parse_itinerary(row, best)
            if not item:
                continue
            # The same trip can appear under each codeshare partner's flight number.
            key = (item["departure"], item["arrival"], item["price"],
                   tuple(l["from"] + l["to"] for l in item["legs"]))
            if key not in seen:
                seen.add(key)
                flights.append(item)
    cheapest = min((x["price"] for x in flights), default=None)
    return {"count": len(flights), "cheapest": cheapest, "insights": _parse_insights(payload, cheapest), "flights": flights}


# --------------------------------------------------------------------------- public API

def search_outbound(s: Search) -> dict:
    """Departing flights. For round trips, prices are the cheapest round-trip total."""
    try:
        return _results(_fetch_payload(s.query()))
    except FlightsNotFound:
        return _results([])


def search_return(s: Search, outbound: list[Segment]) -> dict:
    """Return flights that pair with the chosen outbound; prices are round-trip totals."""
    try:
        res = _results(_fetch_payload(s.query([outbound])))
    except FlightsNotFound:
        res = _results([])
    for f in res["flights"]:
        f["booking_url"] = s.query([outbound, Segment.decode_many(f["id"])]).url()
    return res


def cheapest_by_date(s: Search, days: int = 3) -> list[dict]:
    """Cheapest price for each departure date within ±days, keeping the trip length.

    Runs the searches in parallel (cached for 10 minutes); a date that fails
    or has no flights gets price None rather than failing the whole row.
    """
    trip_len = (s.return_date - s.depart).days if s.return_date else None
    today = date.today()

    def one(offset: int) -> dict:
        dep = s.depart + timedelta(days=offset)
        ret = dep + timedelta(days=trip_len) if trip_len is not None else None
        row = {"depart": dep.isoformat(), "return_date": ret.isoformat() if ret else None, "price": None}
        if dep < today:
            return row
        try:
            row["price"] = search_outbound(replace(s, depart=dep, return_date=ret))["cheapest"]
        except Exception:
            pass
        return row

    with ThreadPoolExecutor(max_workers=4) as pool:
        return list(pool.map(one, range(-days, days + 1)))


def booking_url(s: Search, outbound: list[Segment]) -> str:
    """Google Flights link for a chosen one-way itinerary."""
    return s.query([outbound]).url()
