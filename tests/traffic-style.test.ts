import assert from 'node:assert/strict';
import test from 'node:test';
import { validateStyleMin, type StyleSpecification } from '@maplibre/maplibre-gl-style-spec';

import { TRAFFIC_CONFIG } from '@/constants/config';
import type { MapAssetsPaths } from '@/services/map-assets/types';
import { FONT_STACK_MAP } from '@/services/map-assets/types';
import {
  BUILDINGS_3D_LAYER_ID,
  buildProtomapsStyle,
} from '@/services/map/protomapsStyle';
import {
  TRAFFIC_LAYER_IDS,
  TRAFFIC_SOURCE_ID,
  buildTrafficTileUrl,
  createTrafficLayers,
  deriveTrafficHealthUrl,
  isValidTrafficTileTemplate,
  tileIntersectsPhBounds,
} from '@/services/map/trafficStyle';

import trafficWorker from '../workers/traffic-proxy/src/index';

const MOCK_NATIVE_ASSETS: MapAssetsPaths = {
  version: 'pm-v4-test',
  spritesDir: 'file:///data/user/0/ph.com.yourmaps/files/map-assets/sprites/v4',
  spriteBaseUrl: (flavor) =>
    `file:///data/user/0/ph.com.yourmaps/files/map-assets/sprites/v4/${flavor}`,
  glyphsTemplate:
    'file:///data/user/0/ph.com.yourmaps/files/map-assets/glyphs/{fontstack}/{range}.pbf',
  fontStackMap: FONT_STACK_MAP,
  isBootstrapped: true,
};

function lonLatToTile(lon: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return [x, y];
}

test('createTrafficLayers passes official MapLibre Style Spec validation and slots below 3D buildings & labels', () => {
  for (const theme of ['light', 'dark'] as const) {
    const baseStyle = buildProtomapsStyle({
      theme,
      assets: MOCK_NATIVE_ASSETS,
      pmtilesSource: '/data/user/0/ph.com.yourmaps/files/packs/ph_basemap.pmtiles',
      platform: 'native',
      buildings3D: true,
    });

    // Offline purity check: base Protomaps style must still have zero http(s) URLs
    assert.equal(
      /https?:\/\//i.test(JSON.stringify(baseStyle)),
      false,
      `Base Protomaps ${theme} style must remain 100% offline`
    );

    const trafficLayers = createTrafficLayers(theme, TRAFFIC_SOURCE_ID);
    assert.equal(trafficLayers.length, 3);
    assert.deepEqual(
      trafficLayers.map((l) => l.id),
      [TRAFFIC_LAYER_IDS.casing, TRAFFIC_LAYER_IDS.flow, TRAFFIC_LAYER_IDS.closure]
    );

    const buildingsIdx = baseStyle.layers.findIndex((l) => l.id === BUILDINGS_3D_LAYER_ID);
    assert.ok(buildingsIdx > 0, 'Expected yourmaps-buildings-3d anchor layer in base style');

    const combinedStyle: StyleSpecification = {
      ...baseStyle,
      sources: {
        ...baseStyle.sources,
        [TRAFFIC_SOURCE_ID]: {
          type: 'vector',
          tiles: ['https://traffic.yourmaps.com.ph/v1/flow/{z}/{x}/{y}.pbf'],
          minzoom: TRAFFIC_CONFIG.minZoom,
          maxzoom: TRAFFIC_CONFIG.maxZoom,
        },
      },
      layers: [
        ...baseStyle.layers.slice(0, buildingsIdx),
        ...trafficLayers,
        ...baseStyle.layers.slice(buildingsIdx),
      ],
    };

    const errors = validateStyleMin(combinedStyle);
    assert.deepEqual(
      errors,
      [],
      `Combined ${theme} traffic style validation errors: ${JSON.stringify(errors)}`
    );

    // Z-order invariants: above roads_bridges_highway, below 3D buildings & symbol labels
    const bridgesIdx = combinedStyle.layers.findIndex((l) => l.id === 'roads_bridges_highway');
    const flowIdx = combinedStyle.layers.findIndex((l) => l.id === TRAFFIC_LAYER_IDS.flow);
    const nextBuildingsIdx = combinedStyle.layers.findIndex((l) => l.id === BUILDINGS_3D_LAYER_ID);
    const firstSymbolIdx = combinedStyle.layers.findIndex((l) => l.type === 'symbol');

    assert.ok(bridgesIdx >= 0 && flowIdx > bridgesIdx, 'Traffic must render above highway bridges');
    assert.ok(flowIdx < nextBuildingsIdx, 'Traffic must render below 3D buildings');
    assert.ok(flowIdx < firstSymbolIdx, 'Traffic must render below street & POI symbol labels');
  }
});

test('traffic URL helpers validate templates, derive /health endpoint, and append session keys safely', () => {
  const valid = 'https://traffic.yourmaps.com.ph/v1/flow/{z}/{x}/{y}.pbf';
  assert.equal(isValidTrafficTileTemplate(valid), true);
  assert.equal(isValidTrafficTileTemplate('http://localhost:8787/v1/flow/{z}/{x}/{y}.pbf'), true);
  assert.equal(isValidTrafficTileTemplate(''), false);
  assert.equal(isValidTrafficTileTemplate('https://traffic.yourmaps.com.ph/v1/flow/12/1/1.pbf'), false);
  assert.equal(isValidTrafficTileTemplate('file:///tmp/{z}/{x}/{y}.pbf'), false);

  assert.equal(deriveTrafficHealthUrl(valid), 'https://traffic.yourmaps.com.ph/health');
  assert.equal(
    deriveTrafficHealthUrl('http://localhost:8787/v1/flow/{z}/{x}/{y}.pbf'),
    'http://localhost:8787/health'
  );
  assert.equal(deriveTrafficHealthUrl('invalid'), null);

  assert.equal(buildTrafficTileUrl(valid, 0), valid);
  assert.equal(buildTrafficTileUrl(valid, 3), `${valid}?v=3`);
  assert.equal(buildTrafficTileUrl(`${valid}?foo=1`, 2), `${valid}?foo=1&v=2`);
});

test('tileIntersectsPhBounds accepts Philippines urban centers and rejects out-of-region or invalid zooms', () => {
  const [mnlX, mnlY] = lonLatToTile(121.0244, 14.5547, 13); // Metro Manila (Makati)
  const [cebX, cebY] = lonLatToTile(123.8854, 10.3157, 13); // Cebu City
  const [dvoX, dvoY] = lonLatToTile(125.6128, 7.1907, 13); // Davao City
  const [tyoX, tyoY] = lonLatToTile(139.6917, 35.6895, 13); // Tokyo (outside PH)
  const [nycX, nycY] = lonLatToTile(-74.006, 40.7128, 13); // New York (outside PH)

  assert.equal(tileIntersectsPhBounds(13, mnlX, mnlY), true);
  assert.equal(tileIntersectsPhBounds(13, cebX, cebY), true);
  assert.equal(tileIntersectsPhBounds(13, dvoX, dvoY), true);

  assert.equal(tileIntersectsPhBounds(13, tyoX, tyoY), false);
  assert.equal(tileIntersectsPhBounds(13, nycX, nycY), false);

  // Zoom bounds check (minZoom = 10, maxZoom = 18)
  const [lowX, lowY] = lonLatToTile(121.0244, 14.5547, 9);
  const [highX, highY] = lonLatToTile(121.0244, 14.5547, 19);
  assert.equal(tileIntersectsPhBounds(9, lowX, lowY), false);
  assert.equal(tileIntersectsPhBounds(19, highX, highY), false);
  assert.equal(tileIntersectsPhBounds(13, -1, 0), false);
});

test('Cloudflare Worker traffic proxy enforces health, CORS allowlist, zoom bounds, and PH geofence', async () => {
  const ctx = { waitUntil: () => {} };
  const baseUrl = 'https://traffic.yourmaps.com.ph';

  // /health without secret -> 503
  const healthUnconfigured = await trafficWorker.fetch(
    new Request(`${baseUrl}/health`),
    {},
    ctx
  );
  assert.equal(healthUnconfigured.status, 503);

  // /health with secret -> 200
  const healthConfigured = await trafficWorker.fetch(
    new Request(`${baseUrl}/health`, {
      headers: { Origin: 'https://yourmaps.com.ph' },
    }),
    { TOMTOM_API_KEY: 'test-secret-never-leaked' },
    ctx
  );
  assert.equal(healthConfigured.status, 200);
  assert.equal(healthConfigured.headers.get('Access-Control-Allow-Origin'), 'https://yourmaps.com.ph');

  // Disallowed web Origin -> 403
  const badOrigin = await trafficWorker.fetch(
    new Request(`${baseUrl}/health`, {
      headers: { Origin: 'https://evil.example.com' },
    }),
    { TOMTOM_API_KEY: 'test-secret-never-leaked' },
    ctx
  );
  assert.equal(badOrigin.status, 403);

  // Zoom below minZoom (z=8) -> 400
  const [z8x, z8y] = lonLatToTile(121.0244, 14.5547, 8);
  const lowZoom = await trafficWorker.fetch(
    new Request(`${baseUrl}/v1/flow/8/${z8x}/${z8y}.pbf`),
    { TOMTOM_API_KEY: 'test-secret-never-leaked' },
    ctx
  );
  assert.equal(lowZoom.status, 400);

  // Tile outside Philippines (Tokyo) -> 403
  const [tyoX, tyoY] = lonLatToTile(139.6917, 35.6895, 13);
  const outsidePh = await trafficWorker.fetch(
    new Request(`${baseUrl}/v1/flow/13/${tyoX}/${tyoY}.pbf`),
    { TOMTOM_API_KEY: 'test-secret-never-leaked' },
    ctx
  );
  assert.equal(outsidePh.status, 403);

  // Tile inside Metro Manila without configured secret -> 503 (never echoes key)
  const [mnlX, mnlY] = lonLatToTile(121.0244, 14.5547, 13);
  const noSecret = await trafficWorker.fetch(
    new Request(`${baseUrl}/v1/flow/13/${mnlX}/${mnlY}.pbf`),
    {},
    ctx
  );
  assert.equal(noSecret.status, 503);
});
