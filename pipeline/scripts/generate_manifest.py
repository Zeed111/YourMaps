#!/usr/bin/env python3
"""
Generate `manifest.json` describing the Philippines offline pack artifacts
(version, download URLs, SHA-256 checksums, compressed download sizes, and extracted sizes).

Usage:
  python generate_manifest.py \
    --artifacts-dir ./output \
    --base-url https://github.com/OWNER/YourMaps/releases/download/ph-2026-12-01 \
    --version 2026-12-01 \
    --output ./output/manifest.json
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import sys
from pathlib import Path
from typing import Dict, Optional


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        while True:
            chunk = f.read(1024 * 1024)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def file_entry(
    artifacts_dir: Path,
    base_url: str,
    artifact_id: str,
    download_name: str,
    extracted_name: str,
    compressed: bool,
    required: bool = True,
) -> Optional[Dict]:
    dl_path = artifacts_dir / download_name
    if not dl_path.exists():
        if required:
            raise FileNotFoundError(f"Required pack artifact missing: {dl_path}")
        return None

    ex_path = artifacts_dir / extracted_name
    download_bytes = dl_path.stat().st_size
    extracted_bytes = ex_path.stat().st_size if ex_path.exists() else download_bytes

    entry: Dict = {
        "id": artifact_id,
        "filename": download_name,
        "extractedFilename": extracted_name,
        "compressed": compressed,
        "url": f"{base_url.rstrip('/')}/{download_name}",
        "downloadBytes": download_bytes,
        "extractedBytes": extracted_bytes,
        "sha256": sha256_file(dl_path),
    }
    if ex_path.exists() and ex_path != dl_path:
        entry["extractedSha256"] = sha256_file(ex_path)
    return entry


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate YourMaps offline pack manifest.json")
    parser.add_argument("--artifacts-dir", required=True, help="Directory containing built pack files")
    parser.add_argument("--base-url", required=True, help="Public base URL where pack files are hosted")
    parser.add_argument(
        "--version",
        default=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d"),
        help="Pack version string (default: YYYY-MM-DD UTC)",
    )
    parser.add_argument(
        "--osm-timestamp",
        default=dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        help="ISO-8601 timestamp of the source Geofabrik OSM PBF snapshot",
    )
    parser.add_argument("--output", required=True, help="Output path for manifest.json")
    args = parser.parse_args()

    artifacts_dir = Path(args.artifacts_dir).resolve()
    output_path = Path(args.output).resolve()

    artifacts = []
    # 1. Basemap PMTiles (uncompressed for native HTTP Range resume & direct MapLibre pmtiles:// playback)
    artifacts.append(
        file_entry(
            artifacts_dir,
            args.base_url,
            artifact_id="basemap",
            download_name="ph_basemap.pmtiles",
            extracted_name="ph_basemap.pmtiles",
            compressed=False,
            required=True,
        )
    )

    # 2. Valhalla routing tiles (.tar.gz -> valhalla_tiles.tar)
    artifacts.append(
        file_entry(
            artifacts_dir,
            args.base_url,
            artifact_id="valhalla",
            download_name="ph_valhalla.tar.gz",
            extracted_name="valhalla_tiles.tar",
            compressed=True,
            required=True,
        )
    )

    # 3. Offline Search SQLite DB (.sqlite.gz -> ph_search.sqlite)
    artifacts.append(
        file_entry(
            artifacts_dir,
            args.base_url,
            artifact_id="search",
            download_name="ph_search.sqlite.gz",
            extracted_name="ph_search.sqlite",
            compressed=True,
            required=True,
        )
    )

    # Optional overview z0-z9 PMTiles (listed separately so core 3 artifacts match PackArtifactMeta['id'])
    overview = file_entry(
        artifacts_dir,
        args.base_url,
        artifact_id="overview",
        download_name="ph_overview_z0_z9.pmtiles",
        extracted_name="ph_overview_z0_z9.pmtiles",
        compressed=False,
        required=False,
    )

    total_download = sum(f["downloadBytes"] for f in artifacts)
    total_extracted = sum(f["extractedBytes"] for f in artifacts)

    manifest = {
        "schemaVersion": 1,
        "packId": "philippines-full",
        "name": "Philippines (Full Offline Pack)",
        "version": args.version,
        "generatedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "osmTimestamp": args.osm_timestamp,
        "attribution": "© OpenStreetMap contributors (ODbL) • Protomaps",
        "bbox": [114.3, 4.6, 126.6, 21.1],
        "totalDownloadBytes": total_download,
        "totalExtractedBytes": total_extracted,
        "recommendedFreeBytes": int(total_extracted * 1.35),
        "artifacts": artifacts,
    }
    if overview:
        manifest["overview"] = overview

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(
        f"[manifest] Wrote {output_path} "
        f"(download={total_download / (1024**2):.1f} MB, extracted={total_extracted / (1024**2):.1f} MB)"
    )
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except FileNotFoundError as exc:
        print(f"[manifest] ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
