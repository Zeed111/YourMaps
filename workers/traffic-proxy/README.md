# YourMaps Real-Time Traffic Proxy (Cloudflare Worker)

Zero-secret edge proxy for **TomTom Traffic API v4 Vector Flow Tiles** (`relative` speed mode).

## Why a Proxy?

- **Zero API keys in client binaries**: `TOMTOM_API_KEY` stays strictly in Cloudflare Worker secrets—never in `.apk`, `.ipa`, or web JS bundles.
- **90-second shared edge cache**: All users viewing Metro Manila / Cebu / Davao share cached `.pbf` tiles at the nearest Cloudflare PoP (`MNL`), reducing TomTom free-tier usage by 90%+.
- **Philippines geofence & zoom guard**: Rejects tiles outside `[114.15, 4.45, 126.75, 21.25]` or outside zoom `10..18`.

## 1. Get a Free TomTom API Key

1. Sign up at [developer.tomtom.com](https://developer.tomtom.com/) (no credit card required; 50,000 free tile requests/day).
2. Create an app and copy your API key (ensure **Traffic API** is enabled on the key).

## 2. Run Locally (Development)

```bash
cd workers/traffic-proxy
echo "TOMTOM_API_KEY=your_tomtom_key_here" > .dev.vars
npx wrangler dev --port 8787
```

Then set in the root `.env`:

```env
EXPO_PUBLIC_TRAFFIC_TILE_URL=http://localhost:8787/v1/flow/{z}/{x}/{y}.pbf
```

*(When testing on a physical Android/iOS device over Wi-Fi, replace `localhost` with your computer's LAN IP, e.g. `http://192.168.1.10:8787/v1/flow/{z}/{x}/{y}.pbf`.)*

## 3. Deploy to Cloudflare Workers (Free Tier: 100k req/day)

```bash
cd workers/traffic-proxy
npx wrangler login
npx wrangler secret put TOMTOM_API_KEY
npx wrangler deploy
```

Then set `EXPO_PUBLIC_TRAFFIC_TILE_URL` in `.env` and EAS environment variables to your deployed Worker URL (or custom domain `https://traffic.yourmaps.com.ph/v1/flow/{z}/{x}/{y}.pbf`):

```env
EXPO_PUBLIC_TRAFFIC_TILE_URL=https://traffic.yourmaps.com.ph/v1/flow/{z}/{x}/{y}.pbf
```

## Endpoints

- `GET /health` — Reachability & configuration check (`200` when configured, `503` when `TOMTOM_API_KEY` is missing).
- `GET /v1/flow/{z}/{x}/{y}.pbf` — Cached TomTom relative vector flow tile (`z = 10..18`, Philippines bounds only).
