"""Destination info: weather for the travel dates, country facts, currency rate, local time zone.

Free, keyless sources: Open-Meteo (geocoding, forecast, historical archive) and open.er-api.com
for exchange rates; currencies come from a built-in country table. Visa rules have no reliable free source, so the page
links to official checkers instead of guessing.
"""

import json
import time
import urllib.parse
import urllib.request
from datetime import date, timedelta

USER_AGENT = "TropiraTravel/1.3 (reservation@tropiraeg.com)"
_cache: dict[str, tuple[float, object]] = {}
TTL = 6 * 3600


def _get(url: str, timeout: float = 12) -> object:
    hit = _cache.get(url)
    if hit and time.time() - hit[0] < TTL:
        return hit[1]
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = json.loads(r.read().decode("utf-8"))
    if len(_cache) > 400:
        _cache.clear()
    _cache[url] = (time.time(), data)
    return data


# ISO 3166 country -> ISO 4217 currency for common destinations.
CURRENCIES = {
    "EG": "EGP", "AE": "AED", "SA": "SAR", "QA": "QAR", "KW": "KWD", "BH": "BHD", "OM": "OMR", "JO": "JOD", "LB": "LBP",
    "IQ": "IQD", "IR": "IRR", "IL": "ILS", "PS": "ILS", "SY": "SYP", "YE": "YER", "TR": "TRY", "CY": "EUR", "GR": "EUR",
    "MA": "MAD", "TN": "TND", "DZ": "DZD", "LY": "LYD", "SD": "SDG", "ET": "ETB", "KE": "KES", "TZ": "TZS", "UG": "UGX",
    "ZA": "ZAR", "NG": "NGN", "GH": "GHS", "SN": "XOF", "MU": "MUR", "SC": "SCR", "MV": "MVR", "GB": "GBP", "IE": "EUR",
    "FR": "EUR", "DE": "EUR", "IT": "EUR", "ES": "EUR", "PT": "EUR", "NL": "EUR", "BE": "EUR", "AT": "EUR", "FI": "EUR",
    "MT": "EUR", "LU": "EUR", "SK": "EUR", "SI": "EUR", "HR": "EUR", "EE": "EUR", "LV": "EUR", "LT": "EUR", "CH": "CHF",
    "SE": "SEK", "NO": "NOK", "DK": "DKK", "IS": "ISK", "PL": "PLN", "CZ": "CZK", "HU": "HUF", "RO": "RON", "BG": "BGN",
    "RS": "RSD", "AL": "ALL", "BA": "BAM", "ME": "EUR", "MK": "MKD", "GE": "GEL", "AM": "AMD", "AZ": "AZN", "RU": "RUB",
    "UA": "UAH", "KZ": "KZT", "UZ": "UZS", "US": "USD", "CA": "CAD", "MX": "MXN", "BR": "BRL", "AR": "ARS", "CL": "CLP",
    "CO": "COP", "PE": "PEN", "IN": "INR", "PK": "PKR", "BD": "BDT", "LK": "LKR", "NP": "NPR", "TH": "THB", "MY": "MYR",
    "SG": "SGD", "ID": "IDR", "PH": "PHP", "VN": "VND", "KH": "KHR", "CN": "CNY", "HK": "HKD", "MO": "MOP", "TW": "TWD",
    "KR": "KRW", "JP": "JPY", "AU": "AUD", "NZ": "NZD", "FJ": "FJD",
}

WEATHER_CODES = {0: "Clear", 1: "Mostly clear", 2: "Partly cloudy", 3: "Cloudy", 45: "Fog", 48: "Fog",
                 51: "Light drizzle", 53: "Drizzle", 55: "Drizzle", 61: "Light rain", 63: "Rain", 65: "Heavy rain",
                 71: "Light snow", 73: "Snow", 75: "Heavy snow", 80: "Showers", 81: "Showers", 82: "Heavy showers",
                 95: "Thunderstorm", 96: "Thunderstorm", 99: "Thunderstorm"}


def _weather(lat: float, lng: float, start: date, end: date) -> dict:
    end = min(end, start + timedelta(days=13))
    days_ahead = (start - date.today()).days
    daily = "temperature_2m_max,temperature_2m_min,precipitation_sum,weathercode"
    if days_ahead <= 14:
        url = ("https://api.open-meteo.com/v1/forecast?" + urllib.parse.urlencode({
            "latitude": lat, "longitude": lng, "daily": daily, "timezone": "auto",
            "start_date": start.isoformat(), "end_date": end.isoformat()}))
        kind = "forecast"
    else:
        # Too far ahead for a forecast: show what the same dates were like last year.
        y0, y1 = start.replace(year=start.year - 1), end.replace(year=end.year - 1)
        url = ("https://archive-api.open-meteo.com/v1/archive?" + urllib.parse.urlencode({
            "latitude": lat, "longitude": lng, "daily": daily, "timezone": "auto",
            "start_date": y0.isoformat(), "end_date": y1.isoformat()}))
        kind = "last_year"
    d = _get(url).get("daily", {})
    hi, lo, rain, codes = d.get("temperature_2m_max", []), d.get("temperature_2m_min", []), d.get("precipitation_sum", []), d.get("weathercode", [])
    vals = lambda xs: [x for x in xs if x is not None]
    if not vals(hi):
        return {"kind": kind, "days": []}
    common = max(set(vals(codes)), key=vals(codes).count) if vals(codes) else None
    return {
        "kind": kind,
        "high": round(sum(vals(hi)) / len(vals(hi))), "low": round(sum(vals(lo)) / len(vals(lo))),
        "rain_days": sum(1 for r in vals(rain) if r >= 1),
        "summary": WEATHER_CODES.get(common, ""),
        "days": [{"date": dt, "high": h, "low": l, "rain": r, "sky": WEATHER_CODES.get(c, "")}
                 for dt, h, l, r, c in zip(d.get("time", []), hi, lo, rain, codes)],
    }


def info(city: str, start: date, end: date, home_currency: str = "EGP") -> dict:
    geo = _get("https://geocoding-api.open-meteo.com/v1/search?" + urllib.parse.urlencode(
        {"name": city, "count": 1, "language": "en", "format": "json"}))
    results = geo.get("results") or []
    if not results:
        raise ValueError(f"Couldn't find {city}.")
    g = results[0]
    out = {"city": g.get("name", city), "country": g.get("country"), "country_code": g.get("country_code"),
           "timezone": g.get("timezone"), "lat": g["latitude"], "lng": g["longitude"]}
    try:
        out["weather"] = _weather(g["latitude"], g["longitude"], start, end)
    except Exception:
        out["weather"] = None
    cc = (out.get("country_code") or "").upper()
    out["facts"] = {
        "flag": "".join(chr(0x1F1E6 + ord(ch) - 65) for ch in cc) if len(cc) == 2 else "",
        "currency": CURRENCIES.get(cc),
    }
    try:
        local = (out.get("facts") or {}).get("currency")
        if local and local != home_currency:
            rates = _get(f"https://open.er-api.com/v6/latest/{local}")
            rate = (rates.get("rates") or {}).get(home_currency)
            if rate:
                out["rate"] = {"from": local, "to": home_currency, "value": round(rate, 4)}
    except Exception:
        pass
    out["entry_links"] = [
        {"name": "IATA Travel Centre (passport, visa and health rules)", "url": "https://www.iatatravelcentre.com/"},
        {"name": f"Visa rules for {out['country']} (official government sites)", "url": "https://www.google.com/search?q=" + urllib.parse.quote(f"{out['country']} official e-visa government site")},
    ]
    return out
