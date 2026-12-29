import type {
  DataDrivenPropertyValueSpecification,
  FilterSpecification,
  LineLayerSpecification,
} from '@maplibre/maplibre-gl-style-spec';

import { PH_CAMERA, TRAFFIC_CONFIG } from '@/constants/config';
import type { BoundingBox, ResolvedMapTheme } from '@/types/map';

export const TRAFFIC_SOURCE_ID = 'yourmaps-traffic-flow-src';
export const TRAFFIC_SOURCE_LAYER = 'Traffic flow';

export const TRAFFIC_LAYER_IDS = {
  casing: 'yourmaps-traffic-casing',
  flow: 'yourmaps-traffic-flow',
  closure: 'yourmaps-traffic-closure',
} as const;

export const TRAFFIC_COLORS = {
  light: {
    free: '#16A34A',
    moderate: '#F59E0B',
    heavy: '#EF4444',
    severe: '#991B1B',
    closure: '#DC2626',
    casing: '#FFFFFF',
    closureCasing: '#FFFFFF',
  },
  dark: {
    free: '#22C55E',
    moderate: '#FBBF24',
    heavy: '#F87171',
    severe: '#DC2626',
    closure: '#EF4444',
    casing: '#0F172A',
    closureCasing: '#181A1F',
  },
} as const;

const FLOW_OPEN_FILTER: FilterSpecification = [
  '!=',
  ['coalesce', ['get', 'road_closure'], false],
  true,
];

const FLOW_CLOSED_FILTER: FilterSpecification = [
  '==',
  ['coalesce', ['get', 'road_closure'], false],
  true,
];

function buildRoadTierWidth(extraPx: number): DataDrivenPropertyValueSpecification<number> {
  const z10Major = 2.4 + extraPx;
  const z10Secondary = 1.6 + extraPx;

  const z12Major = 3.4 + extraPx;
  const z12Secondary = 2.6 + extraPx;
  const z12Connecting = 1.6 + extraPx;

  const z14Major = 5.0 + extraPx;
  const z14Secondary = 4.0 + extraPx;
  const z14Connecting = 3.0 + extraPx;
  const z14Local = 2.0 + extraPx;
  const z14Default = 1.6 + extraPx;

  const z18Major = 11.0 + extraPx;
  const z18Secondary = 9.0 + extraPx;
  const z18Connecting = 7.0 + extraPx;
  const z18Local = 5.5 + extraPx;
  const z18Default = 4.5 + extraPx;

  return [
    'interpolate',
    ['exponential', 1.5],
    ['zoom'],
    10,
    [
      'match',
      ['get', 'road_type'],
      ['Motorway', 'International road'],
      z10Major,
      ['Major road', 'Secondary road'],
      z10Secondary,
      0,
    ],
    12,
    [
      'match',
      ['get', 'road_type'],
      ['Motorway', 'International road'],
      z12Major,
      ['Major road', 'Secondary road'],
      z12Secondary,
      ['Connecting road', 'Major local road'],
      z12Connecting,
      0,
    ],
    14,
    [
      'match',
      ['get', 'road_type'],
      ['Motorway', 'International road'],
      z14Major,
      ['Major road', 'Secondary road'],
      z14Secondary,
      ['Connecting road', 'Major local road'],
      z14Connecting,
      ['Local road', 'Minor local road'],
      z14Local,
      z14Default,
    ],
    18,
    [
      'match',
      ['get', 'road_type'],
      ['Motorway', 'International road'],
      z18Major,
      ['Major road', 'Secondary road'],
      z18Secondary,
      ['Connecting road', 'Major local road'],
      z18Connecting,
      ['Local road', 'Minor local road'],
      z18Local,
      z18Default,
    ],
  ];
}

/**
 * Builds MapLibre Style Spec v8 line layers for TomTom Traffic API v4 `relative` Vector Flow Tiles:
 * 1. `casing`: subtle contrast border so maroon/red traffic pops on both light and dark basemaps
 * 2. `flow`: Google Maps-calibrated green / amber / red / dark maroon congestion colors
 * 3. `closure`: dashed high-contrast line for closed road segments (`road_closure === true`)
 */
export function createTrafficLayers(
  theme: ResolvedMapTheme,
  sourceId: string = TRAFFIC_SOURCE_ID,
  layerIdSuffix = ''
): LineLayerSpecification[] {
  const palette = TRAFFIC_COLORS[theme];
  const suffix = layerIdSuffix ? `-${layerIdSuffix}` : '';

  const flowColorExpression: DataDrivenPropertyValueSpecification<string> = [
    'step',
    ['to-number', ['get', 'traffic_level'], 1],
    palette.severe,
    0.25,
    palette.heavy,
    0.55,
    palette.moderate,
    0.8,
    palette.free,
  ];

  const casingLayer: LineLayerSpecification = {
    id: `${TRAFFIC_LAYER_IDS.casing}${suffix}`,
    type: 'line',
    source: sourceId,
    'source-layer': TRAFFIC_SOURCE_LAYER,
    minzoom: TRAFFIC_CONFIG.minZoom,
    filter: FLOW_OPEN_FILTER,
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
    },
    paint: {
      'line-color': palette.casing,
      'line-width': buildRoadTierWidth(1.6),
      'line-opacity': theme === 'dark' ? 0.78 : 0.7,
    },
  };

  const flowLayer: LineLayerSpecification = {
    id: `${TRAFFIC_LAYER_IDS.flow}${suffix}`,
    type: 'line',
    source: sourceId,
    'source-layer': TRAFFIC_SOURCE_LAYER,
    minzoom: TRAFFIC_CONFIG.minZoom,
    filter: FLOW_OPEN_FILTER,
    layout: {
      'line-cap': 'round',
      'line-join': 'round',
    },
    paint: {
      'line-color': flowColorExpression,
      'line-width': buildRoadTierWidth(0),
      'line-opacity': theme === 'dark' ? 0.94 : 0.9,
    },
  };

  const closureLayer: LineLayerSpecification = {
    id: `${TRAFFIC_LAYER_IDS.closure}${suffix}`,
    type: 'line',
    source: sourceId,
    'source-layer': TRAFFIC_SOURCE_LAYER,
    minzoom: TRAFFIC_CONFIG.minZoom,
    filter: FLOW_CLOSED_FILTER,
    layout: {
      'line-cap': 'butt',
      'line-join': 'round',
    },
    paint: {
      'line-color': palette.closure,
      'line-width': [
        'interpolate',
        ['exponential', 1.5],
        ['zoom'],
        10,
        2.6,
        14,
        4.6,
        18,
        9.0,
      ],
      'line-dasharray': [1.6, 1.6],
      'line-opacity': 0.96,
    },
  };

  return [casingLayer, flowLayer, closureLayer];
}

/**
 * Validates that a configured traffic tile template uses HTTP(S) and includes `{z}`, `{x}`, `{y}`.
 */
export function isValidTrafficTileTemplate(template?: string | null): boolean {
  if (!template) return false;
  const trimmed = template.trim();
  return (
    /^https?:\/\//i.test(trimmed) &&
    trimmed.includes('{z}') &&
    trimmed.includes('{x}') &&
    trimmed.includes('{y}')
  );
}

/**
 * Appends a session cache-bust query parameter only when recovering from offline/sleep (`sessionKey > 0`).
 */
export function buildTrafficTileUrl(template: string, sessionKey = 0): string {
  const trimmed = template.trim();
  if (sessionKey <= 0) {
    return trimmed;
  }
  const separator = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${separator}v=${sessionKey}`;
}

/**
 * Derives the `/health` reachability endpoint from a configured proxy tile URL template.
 */
export function deriveTrafficHealthUrl(template?: string | null): string | null {
  if (!isValidTrafficTileTemplate(template)) {
    return null;
  }
  try {
    const sample = template!
      .trim()
      .replace('{z}', '12')
      .replace('{x}', '3425')
      .replace('{y}', '1879');
    const parsed = new URL(sample);
    return `${parsed.origin}/health`;
  } catch {
    return null;
  }
}

/**
 * Computes `[west, south, east, north]` WGS84 bounds for a Web Mercator XYZ tile.
 */
export function tileToBounds(z: number, x: number, y: number): BoundingBox {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  return [west, south, east, north];
}

/**
 * Verifies whether a tile coordinate `(z, x, y)` falls within the allowed zoom range
 * and intersects the Philippines bounding box (matching `workers/traffic-proxy`).
 */
export function tileIntersectsPhBounds(
  z: number,
  x: number,
  y: number,
  bounds: readonly [number, number, number, number] = PH_CAMERA.bounds,
  marginDeg = 0.15
): boolean {
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) {
    return false;
  }
  if (z < TRAFFIC_CONFIG.minZoom || z > TRAFFIC_CONFIG.maxZoom) {
    return false;
  }
  const maxCoord = 2 ** z;
  if (x < 0 || x >= maxCoord || y < 0 || y >= maxCoord) {
    return false;
  }
  const [west, south, east, north] = tileToBounds(z, x, y);
  return (
    east >= bounds[0] - marginDeg &&
    west <= bounds[2] + marginDeg &&
    north >= bounds[1] - marginDeg &&
    south <= bounds[3] + marginDeg
  );
}
