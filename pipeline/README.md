# YourMaps Philippines Offline Data Pipeline

100% free, reproducible data pipeline that transforms Geofabrik's `philippines-latest.osm.pbf` into the three offline packs consumed by YourMaps:

| Artifact | Download Size (est.) | Extracted Size (est.) | Compression | Runtime Consumer |
|---|---:|---:|---|---|
| `ph_basemap.pmtiles` | ~400–650 MB | Same (direct `pmtiles://file:///...`) | **None** (internal gzip tiles) | MapLibre React Native v11 |
| `ph_overview_z0_z9.pmtiles` | ~5–15 MB | Same | **None** | MapLibre (country zoom overview) |
| `ph_valhalla.tar.gz` -> `valhalla_tiles.tar` | ~319 MB | ~668 MB | Gzip (64 KB native stream) | `YourMapsNative` (`valhalla-mobile`) |
| `ph_search.sqlite.gz` -> `ph_search.sqlite` | ~35–45 MB | ~90–120 MB | Gzip (64 KB native stream) | `expo-sqlite` (FTS5 + R\*Tree) |
| `manifest.json` | ~2 KB | — | JSON | App Pack Manager |

> **Important:** `.pmtiles` files MUST be hosted uncompressed (`Content-Type: application/octet-stream`, NO `Content-Encoding: gzip`) so HTTP `Range` (`206 Partial Content`) resumable downloads and Web PMTiles range reads work properly.

---

## Option 1: Automated Monthly Build via GitHub Actions (Recommended, $0)

The workflow [`.github/workflows/build-ph-packs.yml`](../.github/workflows/build-ph-packs.yml) runs on the 1st of each month (and on manual `workflow_dispatch`):

1. Allocates 8 GB swap on the free `ubuntu-latest` runner (prevents OOM on the 7 GB runner during full-PH Valhalla tile compilation).
2. Downloads `https://download.geofabrik.de/asia/philippines-latest.osm.pbf`.
3. Builds:
   - `ph_basemap.pmtiles` + `ph_overview_z0_z9.pmtiles` (supports `extract` mode from Protomaps daily build or `planetiler` mode directly from Geofabrik PBF).
   - `ph_valhalla.tar.gz` via `ghcr.io/gis-ops/docker-valhalla/valhalla:latest`.
   - `ph_search.sqlite.gz` via `pipeline/scripts/build_search_db.py` (`pyosmium` + `shapely`).
   - `manifest.json` with SHA-256 checksums and exact byte sizes.
4. Publishes all files to a **GitHub Release** (`ph-YYYY-MM-DD`, 2 GiB/file limit, unlimited bandwidth, no credit card required).
5. Optionally mirrors all files to **Cloudflare R2** (`packs.yourmaps.com.ph`) if `R2_ACCESS_KEY_ID` is set in repository secrets.

---

## Option 2: Run Locally (Linux / WSL2 / macOS)

### Prerequisites
- Python 3.11+ (`pip install -r pipeline/requirements.txt`)
- Docker (for `ghcr.io/gis-ops/docker-valhalla/valhalla`)
- `pmtiles` CLI (`go-pmtiles` release binary) and/or Java 21+ with `protomaps/basemaps` Planetiler JAR

### Commands
```bash
mkdir -p work output

# 1. Download Geofabrik Philippines extract (~588 MB)
curl -L -o work/philippines-latest.osm.pbf \
  https://download.geofabrik.de/asia/philippines-latest.osm.pbf

# 2. Build offline Search + Reverse Geocoding SQLite DB (~5-10 min)
python3 pipeline/scripts/build_search_db.py \
  --input work/philippines-latest.osm.pbf \
  --output output/ph_search.sqlite \
  --gzip

# 3. Build Valhalla routing tiles (~8-15 min)
bash pipeline/scripts/build_valhalla.sh \
  --input work/philippines-latest.osm.pbf \
  --output-dir output

# 4. Build Protomaps PMTiles (fast extract mode OR full Planetiler mode)
bash pipeline/scripts/build_pmtiles.sh \
  --mode extract \
  --output-dir output

# 5. Generate manifest.json
python3 pipeline/scripts/generate_manifest.py \
  --artifacts-dir output \
  --base-url "https://packs.yourmaps.com.ph/ph/$(date -u +%Y-%m-%d)" \
  --version "$(date -u +%Y-%m-%d)" \
  --output output/manifest.json
```

---

## Switching Hosting to Cloudflare R2 (`packs.yourmaps.com.ph`)

Cloudflare R2 Free Tier provides **10 GB storage**, **10M Class B reads/month**, and **$0 egress**.

1. Create an R2 bucket (e.g., `yourmaps-packs`) and attach custom domain `packs.yourmaps.com.ph`.
2. Configure **CORS** on the bucket so the Web preview (`yourmaps.com.ph` / `localhost:8081`) can perform HTTP `Range` reads against `ph_basemap.pmtiles`:
   ```json
   [
     {
       "AllowedOrigins": [
         "https://yourmaps.com.ph",
         "http://localhost:8081"
       ],
       "AllowedMethods": ["GET", "HEAD"],
       "AllowedHeaders": ["Range", "If-None-Match", "If-Modified-Since"],
       "ExposeHeaders": ["Content-Length", "Content-Range", "Accept-Ranges", "ETag"],
       "MaxAgeSeconds": 86400
     }
   ]
   ```
3. Add these GitHub Actions repository secrets to auto-publish to R2:
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_ENDPOINT` (e.g. `https://<account-id>.r2.cloudflarestorage.com`)
   - `R2_BUCKET` (e.g. `yourmaps-packs`)
   - `R2_PUBLIC_BASE_URL` (e.g. `https://packs.yourmaps.com.ph`)
4. Point the app's `EXPO_PUBLIC_PACK_MANIFEST_URL` env var to `https://packs.yourmaps.com.ph/manifest.json`.

---

## Attribution
Map, search, and routing data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL). Basemap schema by [Protomaps](https://protomaps.com/) (BSD-3).
