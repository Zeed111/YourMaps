import assert from 'node:assert/strict';
import test from 'node:test';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

import type { MapAssetsPaths } from '@/services/map-assets/types';
import { FONT_STACK_MAP } from '@/services/map-assets/types';
import {
  BUILDINGS_3D_LAYER_ID,
  PROTOMAPS_SOURCE_ID,
  buildProtomapsStyle,
} from '@/services/map/protomapsStyle';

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

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value && typeof value === 'object') {
    for (const val of Object.values(value as Record<string, unknown>)) {
      collectStrings(val, out);
    }
  }
  return out;
}

const ALLOWED_LOCAL_FONTS = new Set([
  'NotoSansRegular',
  'NotoSansMedium',
  'NotoSansItalic',
]);

test('buildProtomapsStyle produces 100% offline native styles (light & dark) with zero HTTP URLs', () => {
  for (const theme of ['light', 'dark'] as const) {
    const style = buildProtomapsStyle({
      theme,
      assets: MOCK_NATIVE_ASSETS,
      pmtilesSource: '/data/user/0/ph.com.yourmaps/files/packs/ph_basemap.pmtiles',
      platform: 'native',
      buildings3D: true,
    });

    const serialized = JSON.stringify(style);
    assert.equal(
      /https?:\/\//i.test(serialized),
      false,
      `Offline native ${theme} style must contain ZERO http(s):// URLs`
    );

    const source = style.sources[PROTOMAPS_SOURCE_ID];
    assert.ok(source && source.type === 'vector');
    assert.ok(
      typeof source.url === 'string' && source.url.startsWith('pmtiles://file:///'),
      `Expected pmtiles://file:/// source url, got ${String(source.url)}`
    );

    assert.equal(style.sprite, MOCK_NATIVE_ASSETS.spriteBaseUrl(theme));
    assert.equal(style.glyphs, MOCK_NATIVE_ASSETS.glyphsTemplate);

    // Verify every symbol layer uses space-free local NotoSans* font stacks
    const symbolLayers = style.layers.filter((l) => l.type === 'symbol');
    assert.ok(symbolLayers.length > 0, 'Expected Protomaps symbol layers');

    for (const layer of symbolLayers) {
      const textFont = layer.layout?.['text-font'];
      if (!textFont) continue;
      const strings = collectStrings(textFont).filter((s) => s !== 'literal' && s !== 'case' && s !== 'match' && s !== 'get');
      for (const fontName of strings) {
        assert.equal(
          fontName.includes(' '),
          false,
          `Layer ${layer.id} has font name with space: "${fontName}"`
        );
        if (fontName.startsWith('NotoSans')) {
          assert.ok(
            ALLOWED_LOCAL_FONTS.has(fontName),
            `Unexpected local font "${fontName}" in layer ${layer.id}`
          );
        }
      }
    }
  }
});

test('buildProtomapsStyle toggles 3D buildings fill-extrusion layer visibility at minzoom 15', () => {
  const styleVisible = buildProtomapsStyle({
    theme: 'light',
    assets: MOCK_NATIVE_ASSETS,
    pmtilesSource: 'file:///packs/ph_basemap.pmtiles',
    platform: 'native',
    buildings3D: true,
  });

  const layerOn = styleVisible.layers.find((l) => l.id === BUILDINGS_3D_LAYER_ID);
  assert.ok(layerOn, 'Expected 3D buildings layer to be present');
  assert.equal(layerOn.type, 'fill-extrusion');
  assert.equal(layerOn['source-layer'], 'buildings');
  assert.equal(layerOn.minzoom, 15);
  assert.equal(layerOn.layout?.visibility, 'visible');

  const styleHidden = buildProtomapsStyle({
    theme: 'dark',
    assets: MOCK_NATIVE_ASSETS,
    pmtilesSource: 'file:///packs/ph_basemap.pmtiles',
    platform: 'native',
    buildings3D: false,
  });

  const layerOff = styleHidden.layers.find((l) => l.id === BUILDINGS_3D_LAYER_ID);
  assert.ok(layerOff);
  assert.equal(layerOff.layout?.visibility, 'none');
});

test('buildProtomapsStyle passes official MapLibre Style Spec validation (light & dark, native & web)', () => {
  for (const theme of ['light', 'dark'] as const) {
    for (const buildings3D of [false, true]) {
      const nativeStyle = buildProtomapsStyle({
        theme,
        assets: MOCK_NATIVE_ASSETS,
        pmtilesSource: '/data/user/0/ph.com.yourmaps/files/packs/ph_basemap.pmtiles',
        platform: 'native',
        buildings3D,
      });
      const nativeErrors = validateStyleMin(nativeStyle);
      assert.deepEqual(
        nativeErrors,
        [],
        `Native ${theme} (3D=${buildings3D}) style validation errors: ${JSON.stringify(nativeErrors)}`
      );

      const webStyle = buildProtomapsStyle({
        theme,
        assets: {
          ...MOCK_NATIVE_ASSETS,
          spritesDir: '/map-assets/sprites/v4',
          spriteBaseUrl: (f) => `/map-assets/sprites/v4/${f}`,
          glyphsTemplate: '/map-assets/glyphs/{fontstack}/{range}.pbf',
        },
        pmtilesSource: 'pmtiles://local-file/ph_basemap.pmtiles',
        platform: 'web',
        webOrigin: 'http://localhost:8081',
        buildings3D,
      });
      const webErrors = validateStyleMin(webStyle);
      assert.deepEqual(
        webErrors,
        [],
        `Web ${theme} (3D=${buildings3D}) style validation errors: ${JSON.stringify(webErrors)}`
      );
    }
  }
});
