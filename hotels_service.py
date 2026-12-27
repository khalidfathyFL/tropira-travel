"""Google Hotels search built on `stays` (unofficial Google Hotels client).

stays validates currency against a short list (no EGP, AED, SAR...), but Google
accepts any ISO code: the code is only ever written into the request as text.
We build the filters with an allowed currency, then swap in the real code.
"""

import time
from datetime import date
from types import SimpleNamespace

from stays import Currency, DateRange, GuestInfo, HotelSearchFilters, Location, MinGuestRating, SearchHotels, SortBy
from stays.search.hotels import RPC_ID, parse_detail_response

CACHE_TTL_SECONDS = 600
_cache: dict[tuple, tuple[float, object]] = {}
_client: SearchHotels | None = None

SORTS = {"relevance": "RELEVANCE", "price": "LOWEST_PRICE", "rating": "HIGHEST_RATING", "reviews": "MOST_REVIEWED"}
AMENITY_LABELS = {
    "WIFI": "Free Wi-Fi", "FREE_WIFI": "Free Wi-Fi", "POOL": "Pool", "INDOOR_POOL": "Indoor pool", "OUTDOOR_POOL": "Outdoor pool",
    "GYM": "Gym", "FITNESS_CENTER": "Gym", "SPA": "Spa", "PARKING": "Parking", "FREE_PARKING": "Free parking",
    "BREAKFAST": "Breakfast", "FREE_BREAKFAST": "Free breakfast", "RESTAURANT": "Restaurant", "BAR": "Bar",
    "ROOM_SERVICE": "Room service", "AIRPORT_SHUTTLE": "Airport shuttle", "BEACH_ACCESS": "Beach access",
    "AIR_CONDITIONING": "Air-conditioned", "PET_FRIENDLY": "Pet-friendly", "KID_FRIENDLY": "Kid-friendly",
    "ALL_INCLUSIVE": "All-inclusive", "ACCESSIBLE": "Accessible", "KITCHEN": "Kitchen", "LAUNDRY": "Laundry",
}
RATINGS = {3.5: MinGuestRating.THREE_FIVE_PLUS, 4.0: MinGuestRating.FOUR_ZERO_PLUS, 4.5: MinGuestRating.FOUR_FIVE_PLUS}
CANCELLATION_LABELS = {"free_until": "Free cancellation", "free": "Free cancellation", "non_refundable": "Non-refundable",
                       "partial": "Partly refundable"}


def _client_() -> SearchHotels:
    global _client
    if _client is None:
        _client = SearchHotels()
    return _client


def _with_currency(filters: HotelSearchFilters, code: str) -> HotelSearchFilters:
    return filters.model_copy(update={"currency": SimpleNamespace(value=code.upper())})


CACHE_MAX_ENTRIES = 300
MAX_UPSTREAM_CALLS_PER_REQUEST = 2


def _peek(key: tuple):
    """Cached value or None; never calls Google."""
    hit = _cache.get(key)
    return hit[1] if hit and time.time() - hit[0] < CACHE_TTL_SECONDS else None


def _cached(key: tuple, fn):
    value = _peek(key)
    if value is not None:
        return value
    value = fn()
    if len(_cache) >= CACHE_MAX_ENTRIES:  # drop the oldest entries
        for k, _ in sorted(_cache.items(), key=lambda kv: kv[1][0])[: CACHE_MAX_ENTRIES // 5]:
            _cache.pop(k, None)
    _cache[key] = (time.time(), value)
    return value


def _amenities(raw) -> list[str]:
    names = []
    for a in raw or []:
        code = getattr(a, "name", None) or str(a).split(".")[-1]
        label = AMENITY_LABELS.get(code) or code.replace("_", " ").capitalize()
        if label not in names:
            names.append(label)
    return names


def _clean_time(t: str | None) -> str | None:
    return t.replace(" ", " ") if t else None


def _search_key(city, check_in, check_out, adults, children, currency, sort, stars, min_rating, free_cancellation):
    return ("search", city.lower(), check_in, check_out, adults, children, currency, sort, tuple(stars or ()), min_rating, free_cancellation)


def _one_search(city, check_in, check_out, adults, children, currency, sort, stars, min_rating, free_cancellation):
    """One Google Hotels request (about 15-20 hotels); cached for 10 minutes."""
    key = _search_key(city, check_in, check_out, adults, children, currency, sort, stars, min_rating, free_cancellation)

    def run():
        filters = HotelSearchFilters(
            location=Location(query=f"hotels in {city}"),
            dates=DateRange(check_in=check_in, check_out=check_out),
            guests=GuestInfo(adults=max(1, adults), children=children, child_ages=[8] * children),
            currency=Currency.USD,
            sort_by=SortBy[SORTS.get(sort, "RELEVANCE")],
            hotel_class=stars or [],
            min_guest_rating=RATINGS.get(min_rating),
            free_cancellation=free_cancellation,
        )
        return _client_().search(_with_currency(filters, currency))

    return _cached(key, run)


def _variants(sort: str, stars: list[int] | None) -> list[tuple[str, list[int] | None]]:
    """Searches to page through. Google returns ~20 hotels per request with no usable paging,
    so each further page asks again with a different sort or star class."""
    classes = sorted(stars) if stars else [5, 4, 3, 2]
    variants = [(sort, stars or None)]
    if sort != "price":
        variants.append(("price", stars or None))
    for c in classes:
        variants += [("relevance", [c]), ("price", [c])]
    return variants


def _hotel_dict(h, nights: int) -> dict:
    return {
        "key": h.entity_key,
        "name": h.name,
        "price": h.display_price,          # per night
        "total": h.display_price * nights,
        "stars": h.star_class,
        "rating": h.overall_rating,
        "reviews": h.review_count,
        "deal_pct": h.deal_pct,
        "image": (h.image_urls or [None])[0],
        "lat": h.latitude, "lng": h.longitude,
        "amenities": _amenities(h.amenities_available)[:6],
        "nearby": [{"name": n.name, "mode": n.mode, "minutes": n.duration_minutes} for n in (h.nearby or [])[:3]],
        "check_in_time": _clean_time(h.check_in_time),
        "check_out_time": _clean_time(h.check_out_time),
    }


def search(
    city: str,
    check_in: date,
    check_out: date,
    adults: int = 1,
    children: int = 0,
    currency: str = "USD",
    sort: str = "relevance",
    stars: list[int] | None = None,
    min_rating: float | None = None,
    free_cancellation: bool = False,
    batch: int = 0,
) -> dict:
    """One batch of hotels (batch 0 = first page). Returns only hotels not seen in earlier
    batches, plus `next_batch` (None when there is nothing more to fetch)."""
    nights = max(1, (check_out - check_in).days)
    variants = _variants(sort, stars)
    batch = max(0, min(batch, len(variants) - 1))

    def fetch(i):
        sort_i, stars_i = variants[i]
        return _one_search(city, check_in, check_out, adults, children, currency, sort_i, stars_i, min_rating, free_cancellation)

    # Hotels from earlier batches, from the cache only: never refetch them (the page also
    # de-duplicates by key, so a cache miss here just means a possible repeat, not an error).
    seen = set()
    for i in range(batch):
        sort_i, stars_i = variants[i]
        cached = _peek(_search_key(city, check_in, check_out, adults, children, currency, sort_i, stars_i, min_rating, free_cancellation))
        seen.update(h.entity_key for h in cached or [])

    hotels, i, calls = [], batch, 0
    while i < len(variants) and calls < MAX_UPSTREAM_CALLS_PER_REQUEST:
        calls += 1
        results = fetch(i)  # an upstream failure surfaces as an error (no silent retries here)
        hotels = [_hotel_dict(h, nights) for h in results
                  if h.display_price is not None and h.entity_key not in seen]
        # de-duplicate within the batch too
        uniq, keys = [], set()
        for h in hotels:
            if h["key"] not in keys:
                keys.add(h["key"]); uniq.append(h)
        hotels = uniq
        i += 1
        if hotels:
            break
        seen.update(h.entity_key for h in results)
    return {
        "nights": nights,
        "batch": batch,
        "next_batch": i if i < len(variants) else None,
        "count": len(hotels),
        "hotels": hotels,
    }


def details(key: str, check_in: date, check_out: date, currency: str = "USD") -> dict:
    def run():
        filters = HotelSearchFilters(
            location=Location(query="hotels"),
            dates=DateRange(check_in=check_in, check_out=check_out),
            currency=Currency.USD,
            entity_key=key,
        )
        return parse_detail_response(_client_()._client.post_rpc(RPC_ID, _with_currency(filters, currency).format()))

    d = _cached(("detail", key, check_in, check_out, currency), run)
    rates, seen = [], set()
    for room in d.rooms or []:
        for rp in room.rates:
            if rp.price is None or rp.provider in seen:
                continue
            seen.add(rp.provider)
            kind = getattr(rp.cancellation, "kind", rp.cancellation)
            kind = getattr(kind, "value", kind)
            rates.append({
                "provider": rp.provider,
                "price": rp.price,  # per night, in the requested currency (stays mislabels it as USD)
                "cancellation": CANCELLATION_LABELS.get(str(kind)) if kind else None,
                "breakfast": bool(rp.breakfast_included),
                "taxes_included": bool(rp.includes_taxes_and_fees),
                "url": rp.deeplink_url,
            })
    rates.sort(key=lambda r: r["price"])
    return {
        "key": key,
        "name": d.name,
        "address": d.address,
        "phone": d.phone,
        "description": (d.description or "")[:400] or None,
        "lat": d.latitude, "lng": d.longitude,
        "check_in_time": _clean_time(d.check_in_time),
        "check_out_time": _clean_time(d.check_out_time),
        "images": (d.image_urls or [])[:12],
        "rates": rates[:6],
        "reviews": [
            {"author": r.author_name, "rating": r.rating, "text": (r.body or "")[:400],
             "date": str(r.review_date) if r.review_date else None, "source": r.source}
            for r in (d.recent_reviews or [])[:5] if r.body
        ],
    }
