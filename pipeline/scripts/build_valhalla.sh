#!/usr/bin/env bash
# Build Philippines Valhalla routing tiles (`valhalla_tiles.tar` + `ph_valhalla.tar.gz`)
# from Geofabrik's `philippines-latest.osm.pbf` using the official free Docker image
# `ghcr.io/gis-ops/docker-valhalla/valhalla:latest`.
#
# Output:
#   <output-dir>/valhalla_tiles.tar  (~668 MB extracted, used directly by valhalla-mobile on device)
#   <output-dir>/ph_valhalla.tar.gz  (~319 MB compressed download pack)

set -euo pipefail

INPUT_PBF=""
OUT_DIR="./output"
WORK_DIR="./work/valhalla"
VALHALLA_IMAGE="${VALHALLA_IMAGE:-ghcr.io/gis-ops/docker-valhalla/valhalla:latest}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --input)
      INPUT_PBF="$2"
      shift 2
      ;;
    --output-dir)
      OUT_DIR="$2"
      shift 2
      ;;
    --work-dir)
      WORK_DIR="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

if [[ -z "${INPUT_PBF}" || ! -f "${INPUT_PBF}" ]]; then
  echo "[valhalla] ERROR: --input <philippines-latest.osm.pbf> is required." >&2
  exit 1
fi

mkdir -p "${OUT_DIR}" "${WORK_DIR}"
ABS_WORK="$(cd "${WORK_DIR}" && pwd)"
ABS_OUT="$(cd "${OUT_DIR}" && pwd)"

echo "[valhalla] Staging $(basename "${INPUT_PBF}") into ${ABS_WORK}..."
cp -f "${INPUT_PBF}" "${ABS_WORK}/philippines-latest.osm.pbf"

echo "[valhalla] Building routing tiles + admins + tar archive via ${VALHALLA_IMAGE}..."
docker run --rm \
  -v "${ABS_WORK}:/custom_files" \
  -e build_admins=True \
  -e build_time_zones=True \
  -e build_tar=True \
  -e build_elevation=False \
  -e use_tiles_ignore_pbf=False \
  -e serve_tiles=False \
  "${VALHALLA_IMAGE}"

if [[ ! -f "${ABS_WORK}/valhalla_tiles.tar" ]]; then
  echo "[valhalla] ERROR: Expected ${ABS_WORK}/valhalla_tiles.tar was not produced." >&2
  exit 1
fi

cp -f "${ABS_WORK}/valhalla_tiles.tar" "${ABS_OUT}/valhalla_tiles.tar"

echo "[valhalla] Compressing valhalla_tiles.tar -> ph_valhalla.tar.gz..."
if command -v pigz >/dev/null 2>&1; then
  pigz -9 -c "${ABS_OUT}/valhalla_tiles.tar" > "${ABS_OUT}/ph_valhalla.tar.gz"
else
  gzip -9 -c "${ABS_OUT}/valhalla_tiles.tar" > "${ABS_OUT}/ph_valhalla.tar.gz"
fi

echo "[valhalla] Done:"
ls -lh "${ABS_OUT}/valhalla_tiles.tar" "${ABS_OUT}/ph_valhalla.tar.gz"
