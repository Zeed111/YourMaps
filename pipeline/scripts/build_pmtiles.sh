#!/usr/bin/env bash
# Build Philippines Protomaps v4 PMTiles (`ph_basemap.pmtiles` + `ph_overview_z0_z9.pmtiles`).
#
# Modes:
#   --mode planetiler (default): Build directly from Geofabrik `philippines-latest.osm.pbf`
#     using official `protomaps/basemaps` Planetiler JAR (exact snapshot parity with routing & search).
#   --mode extract: Extract Philippines directly from Protomaps daily planet build via `pmtiles extract`
#     (fast, low RAM, zero Java required).
#
# IMPORTANT: `.pmtiles` files MUST be hosted UNCOMPRESSED (`application/octet-stream`, no gzip)
# because internal vector tiles are already gzip-compressed and HTTP Range resume requires raw bytes.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PIPELINE_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REGION_GEOJSON="${PIPELINE_DIR}/geo/philippines.geojson"

MODE="planetiler"
INPUT_PBF=""
OUT_DIR="./output"
PROTOMAPS_JAR="${PROTOMAPS_JAR:-./tools/protomaps-basemap.jar}"
PROTOMAPS_BUILD_DATE="${PROTOMAPS_BUILD_DATE:-}"
JAVA_XMX="${JAVA_XMX:-5g}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      MODE="$2"
      shift 2
      ;;
    --input)
      INPUT_PBF="$2"
      shift 2
      ;;
    --output-dir)
      OUT_DIR="$2"
      shift 2
      ;;
    --jar)
      PROTOMAPS_JAR="$2"
      shift 2
      ;;
    --date)
      PROTOMAPS_BUILD_DATE="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

mkdir -p "${OUT_DIR}"
BASEMAP_OUT="${OUT_DIR}/ph_basemap.pmtiles"
OVERVIEW_OUT="${OUT_DIR}/ph_overview_z0_z9.pmtiles"

if [[ "${MODE}" == "planetiler" ]]; then
  if [[ -z "${INPUT_PBF}" || ! -f "${INPUT_PBF}" ]]; then
    echo "[pmtiles] ERROR: --input <philippines-latest.osm.pbf> is required in planetiler mode." >&2
    exit 1
  fi
  if [[ ! -f "${PROTOMAPS_JAR}" ]]; then
    echo "[pmtiles] ERROR: Protomaps basemap JAR not found at ${PROTOMAPS_JAR}." >&2
    echo "[pmtiles] Build or download from https://github.com/protomaps/basemaps/tree/main/tiles" >&2
    exit 1
  fi

  echo "[pmtiles] Building ${BASEMAP_OUT} via Planetiler (Java -Xmx${JAVA_XMX})..."
  java "-Xmx${JAVA_XMX}" -jar "${PROTOMAPS_JAR}" \
    --osm-path="${INPUT_PBF}" \
    --output="${BASEMAP_OUT}" \
    --bounds="114.3,4.6,126.6,21.1" \
    --maxzoom=15 \
    --download \
    --force

  if command -v pmtiles >/dev/null 2>&1; then
    echo "[pmtiles] Slicing country overview z0-z9 -> ${OVERVIEW_OUT}..."
    pmtiles extract "${BASEMAP_OUT}" "${OVERVIEW_OUT}" \
      --region="${REGION_GEOJSON}" \
      --maxzoom=9
  else
    echo "[pmtiles] WARNING: pmtiles CLI not found; skipping z0-z9 overview slice."
  fi

elif [[ "${MODE}" == "extract" ]]; then
  if ! command -v pmtiles >/dev/null 2>&1; then
    echo "[pmtiles] ERROR: go-pmtiles CLI ('pmtiles') is required in extract mode." >&2
    exit 1
  fi

  # Probe recent Protomaps daily planet builds (2..7 days ago) so a single skipped daily build never fails CI
  if [[ -z "${PROTOMAPS_BUILD_DATE}" ]]; then
    for DAYS_AGO in 2 3 4 5 6 7; do
      CANDIDATE_DATE="$(date -u -d "${DAYS_AGO} days ago" +%Y%m%d 2>/dev/null || date -u -v-${DAYS_AGO}d +%Y%m%d)"
      CANDIDATE_URL="https://build.protomaps.com/${CANDIDATE_DATE}.pmtiles"
      if curl -fsI "${CANDIDATE_URL}" >/dev/null 2>&1; then
        PROTOMAPS_BUILD_DATE="${CANDIDATE_DATE}"
        break
      fi
    done
  fi
  if [[ -z "${PROTOMAPS_BUILD_DATE}" ]]; then
    echo "[pmtiles] ERROR: Could not locate a recent build on build.protomaps.com." >&2
    exit 1
  fi
  PLANET_URL="https://build.protomaps.com/${PROTOMAPS_BUILD_DATE}.pmtiles"

  echo "[pmtiles] Extracting Philippines (z0-z15) from ${PLANET_URL}..."
  pmtiles extract "${PLANET_URL}" "${BASEMAP_OUT}" \
    --region="${REGION_GEOJSON}" \
    --maxzoom=15

  echo "[pmtiles] Extracting Philippines overview (z0-z9) -> ${OVERVIEW_OUT}..."
  pmtiles extract "${BASEMAP_OUT}" "${OVERVIEW_OUT}" \
    --region="${REGION_GEOJSON}" \
    --maxzoom=9
else
  echo "[pmtiles] ERROR: Invalid --mode '${MODE}'. Use 'planetiler' or 'extract'." >&2
  exit 1
fi

echo "[pmtiles] Done:"
ls -lh "${BASEMAP_OUT}" "${OVERVIEW_OUT}" 2>/dev/null || ls -lh "${BASEMAP_OUT}"
