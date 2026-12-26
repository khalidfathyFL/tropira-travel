# Tropira Travel

Search flights and hotels with live prices from Google Flights and Google Hotels.
Pick a departing flight, then a matching return, add a hotel, and download a clean itinerary PDF.


## Features

- Round-trip and one-way search with passengers, cabin class and bags
- Choose a departing flight, then the return flights that pair with it (round-trip totals)
- Filters (stops, airlines, price, times, duration, emissions), Best / Cheapest sorting
- Flexible dates: cheapest price for ±3 or ±7 days, any stops or nonstop only
- Price insight (low / typical / high) with a price trend
- Hotels at your destination for your exact stay, with booking sites and cancellation terms
- Itinerary PDF without prices, and free "getting there" links (Mozio, Google Maps)
- Price alerts with Telegram or email messages (when you run it yourself)

## How it works

| Part | What it is | Where it runs |
|---|---|---|
| Website | `index.html` + `static/` | Vercel (with the API) or GitHub Pages |
| API | FastAPI app (`main.py`) using [fast-flights](https://github.com/AWeirdDev/flights) and [stays](https://github.com/him229/stays) | Vercel, Render, or your own PC |

Google has no public Flights or Hotels API. Both libraries read the same data the Google websites use, so they can break
when Google changes something, and heavy traffic can get rate-limited.

## Run it on your PC

```powershell
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
start.bat
```

Then open http://127.0.0.1:8000. For price alert messages, copy `.env.example` to `.env` and fill in Telegram or email.

## Put it online

### Vercel (recommended, free)

Vercel runs the website and the API together at one address.

1. Go to https://vercel.com/new, sign in with GitHub, and **Import** `tropira-travel`.
2. Keep the defaults and click **Deploy**. No settings are needed: on Vercel the app turns on public mode
   (price alerts off) by itself.
3. Open the address Vercel gives you, for example `https://tropira-travel.vercel.app`.

Every push to `main` redeploys automatically. Vercel's free Hobby plan is for personal, non-commercial use.

### Render + GitHub Pages (alternative)

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/khalidfathyFL/tropira-travel)

1. Deploy the API with the button above (uses `render.yaml`, free plan; it sleeps when idle).
2. In this repository: **Settings → Secrets and variables → Actions → Variables**, set `API_URL` to the Render address,
   then re-run the **Deploy website to GitHub Pages** workflow.

The public API runs with `PUBLIC_MODE=1`, which turns price alerts off (there are no user accounts yet).
