"""Airport transfers: driving distance and time between an airport and a destination.

Free OpenStreetMap services, used politely (cached, identified, low volume):
  * Nominatim to turn a place name into coordinates (max ~1 request/second)
  * OSRM's public router for the driving route
Prices are not estimated here; the page links to booking services and to Tropira.
"""

import json
import math
import threading
import time
import urllib.parse
import urllib.request

USER_AGENT = "TropiraTravel/1.2 (reservation@tropiraeg.com)"
_geo_cache: dict[str, tuple[float, float, str] | None] = {}
_route_cache: dict[tuple, dict] = {}
_place_cache: dict[tuple, list] = {}
_geo_lock = threading.Lock()


def _get_json(url: str, timeout: float = 15) -> object:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Language": "en"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


MAX_GEO_WAIT_SECONDS = 3.0
_next_geo_slot = 0.0


def geocode(query: str) -> tuple[float, float, str] | None:
    """(lat, lng, display name) for a place, or None. Cached; at most one Nominatim call per second.

    The lock only reserves a time slot; waiting and the HTTP call happen outside it, and a
    request that would wait more than a few seconds is refused instead of queueing up.
    """
    global _next_geo_slot
    key = query.strip().lower()
    if key in _geo_cache:
        return _geo_cache[key]
    with _geo_lock:
        now = time.time()
        slot = max(now, _next_geo_slot)
        if slot - now > MAX_GEO_WAIT_SECONDS:
            raise RuntimeError("map lookup busy")
        _next_geo_slot = slot + 1.05
    if slot > now:
        time.sleep(slot - now)
    if key in _geo_cache:  # another request may have filled it while we waited
        return _geo_cache[key]
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": query, "format": "json", "limit": 1})
    data = _get_json(url)
    hit = None
    if isinstance(data, list) and data:
        hit = (float(data[0]["lat"]), float(data[0]["lon"]), data[0].get("display_name", query))
    if len(_geo_cache) > 500:
        _geo_cache.clear()
    _geo_cache[key] = hit
    return hit


def _haversine_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def route(a: tuple[float, float], b: tuple[float, float]) -> dict:
    """Driving distance (km) and time (min). Falls back to a straight-line estimate if OSRM is down."""
    key = (round(a[0], 4), round(a[1], 4), round(b[0], 4), round(b[1], 4))
    if key in _route_cache:
        return _route_cache[key]
    try:
        url = (f"https://router.project-osrm.org/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}"
               "?overview=simplified&geometries=geojson")
        data = _get_json(url)
        r = data["routes"][0]
        line = [[round(lat, 5), round(lng, 5)] for lng, lat in r["geometry"]["coordinates"]]
        result = {"km": round(r["distance"] / 1000, 1), "minutes": round(r["duration"] / 60), "estimated": False, "line": line}
    except Exception:
        km = _haversine_km(a, b) * 1.3  # typical road detour factor
        result = {"km": round(km, 1), "minutes": round(km / 45 * 60), "estimated": True, "line": [[a[0], a[1]], [b[0], b[1]]]}
    if len(_route_cache) > 500:
        _route_cache.clear()
    _route_cache[key] = result
    return result


PHOTON = "https://photon.komoot.io"
PLACE_ICONS = {"hotel": "hotel", "hostel": "hotel", "guest_house": "hotel", "apartment": "hotel", "motel": "hotel",
               "aerodrome": "airport", "restaurant": "food", "cafe": "food", "mall": "shop", "supermarket": "shop"}


def _place(feature: dict) -> dict | None:
    p, coords = feature.get("properties", {}), feature.get("geometry", {}).get("coordinates")
    if not coords:
        return None
    name = p.get("name") or " ".join(x for x in (p.get("housenumber"), p.get("street")) if x)
    if not name:
        return None
    area = ", ".join(dict.fromkeys(x for x in (p.get("street") if p.get("name") else None, p.get("district"),
                                                p.get("city") or p.get("county"), p.get("country")) if x))
    return {"name": name, "area": area, "kind": PLACE_ICONS.get(p.get("osm_value"), "place"),
            "lat": round(coords[1], 6), "lng": round(coords[0], 6)}


def places(query: str, near_lat: float | None = None, near_lng: float | None = None) -> list[dict]:
    """Type-ahead place search (Photon, OpenStreetMap). Results near the airport rank first."""
    key = (query.strip().lower(), round(near_lat or 0, 2), round(near_lng or 0, 2))
    if key in _place_cache:
        return _place_cache[key]
    params = {"q": query, "limit": 7, "lang": "en"}
    if near_lat is not None and near_lng is not None:
        params.update(lat=near_lat, lon=near_lng)
    data = _get_json(f"{PHOTON}/api/?" + urllib.parse.urlencode(params), timeout=8)
    found = [x for x in (_place(f) for f in data.get("features", [])) if x]
    if len(_place_cache) > 1000:
        _place_cache.clear()
    _place_cache[key] = found
    return found


def reverse(lat: float, lng: float) -> dict:
    """Name of the place at a map point (for a dropped or dragged pin)."""
    data = _get_json(f"{PHOTON}/reverse?" + urllib.parse.urlencode({"lat": lat, "lon": lng, "lang": "en"}), timeout=8)
    feats = data.get("features") or []
    place = _place(feats[0]) if feats else None
    return place or {"name": f"{lat:.5f}, {lng:.5f}", "area": "", "kind": "place", "lat": lat, "lng": lng}


def vehicles(passengers: int, bags: int) -> list[dict]:
    """Vehicle suggestions for the group, best fit first."""
    options = [
        {"type": "Sedan", "seats": 3, "bags": 3, "note": "Standard car, up to 3 passengers"},
        {"type": "Minivan", "seats": 6, "bags": 6, "note": "Up to 6 passengers with luggage"},
        {"type": "Van", "seats": 10, "bags": 10, "note": "Groups and families, up to 10"},
        {"type": "Minibus", "seats": 18, "bags": 18, "note": "Large groups, up to 18"},
    ]
    fits = [o for o in options if o["seats"] >= passengers and o["bags"] >= bags] or [options[-1]]
    return fits[:2]


def plan(airport: str, destination: str, dest_lat: float | None, dest_lng: float | None,
         passengers: int, bags: int) -> dict:
    a = geocode(airport)
    if a is None:
        raise ValueError(f"Couldn't find '{airport}' on the map.")
    if dest_lat is not None and dest_lng is not None:
        b = (dest_lat, dest_lng, destination)
    else:
        b = geocode(destination)
        if b is None:
            raise ValueError(f"Couldn't find '{destination}' on the map. Try a hotel name with the city.")
    r = route((a[0], a[1]), (b[0], b[1]))
    return {
        "from": {"name": airport, "lat": a[0], "lng": a[1]},
        "to": {"name": destination, "address": b[2], "lat": b[0], "lng": b[1]},
        **r,
        "vehicles": vehicles(passengers, bags),
    }
