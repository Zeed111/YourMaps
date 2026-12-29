export const APP_CONFIG = {
  name: 'YourMaps',
  domain: 'yourmaps.com.ph',
  webUrl: 'https://yourmaps.com.ph',
  scheme: 'yourmaps',
  bundleId: 'ph.com.yourmaps',
  androidPackage: 'ph.com.yourmaps',
  attribution: '© OpenStreetMap contributors · Protomaps',
} as const;

/**
 * Default camera centers in [longitude, latitude] order (GeoJSON / MapLibre v11 convention).
 */
export const PH_CAMERA = {
  /** Metro Manila (Makati CBD / Ayala) default focused start */
  metroManilaCenter: [121.0244, 14.5547] as readonly [number, number],
  metroManilaZoom: 12,
  /** Philippines archipelago overview */
  countryCenter: [122.5, 12.8] as readonly [number, number],
  countryZoom: 5.5,
  /** [west, south, east, north] bounding box covering the Philippines */
  bounds: [114.3, 4.6, 126.6, 21.1] as readonly [number, number, number, number],
  /** Max 3D pitch capped at 60° to prevent horizon tile explosion on mid-range phones */
  maxPitch: 60,
  navPitch: 56,
  navZoom: 17,
} as const;

export const DEFAULT_PACK_MANIFEST_URL = 'https://packs.yourmaps.com.ph/manifest.json';

export const PACK_MANIFEST_URL: string =
  process.env.EXPO_PUBLIC_PACK_MANIFEST_URL?.trim() || DEFAULT_PACK_MANIFEST_URL;

/**
 * Enforce at least 2.2 GB free disk space before downloading/extracting the full PH bundle
 * (~1.4–1.7 GB extracted + ~320 MB transient headroom during sequential gunzip).
 */
export const MIN_FREE_DISK_BYTES = Math.round(2.2 * 1024 ** 3);

export const PACK_FILENAMES = {
  basemap: 'ph_basemap.pmtiles',
  overviewBasemap: 'ph_overview_z0_z9.pmtiles',
  valhallaArchive: 'ph_valhalla.tar.gz',
  valhallaTar: 'valhalla_tiles.tar',
  searchDbArchive: 'ph_search.sqlite.gz',
  searchDb: 'ph_search.sqlite',
  manifest: 'manifest.json',
} as const;

export const PACK_DIRS = {
  packs: 'packs',
  mapAssets: 'map-assets',
} as const;

export const TRAFFIC_CONFIG = {
  /** Public edge-proxy vector tile template (`{z}`, `{x}`, `{y}`). Empty when unconfigured. */
  tileUrlTemplate: process.env.EXPO_PUBLIC_TRAFFIC_TILE_URL?.trim() || '',
  minZoom: 10,
  maxZoom: 18,
  refreshIntervalMs: 90_000,
  probeTimeoutMs: 4_500,
  attribution: '© TomTom Traffic',
} as const;
