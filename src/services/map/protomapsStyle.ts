import type {
  FillExtrusionLayerSpecification,
  LayerSpecification,
  StyleSpecification,
} from '@maplibre/maplibre-gl-style-spec';
import { layers, namedFlavor, type Flavor } from '@protomaps/basemaps';

import { APP_CONFIG } from '@/constants/config';
import {
  FONT_STACK_MAP,
  normalizeFileUri,
  normalizeProtomapsFontStack,
  type MapAssetsPaths,
} from '@/services/map-assets';
import type { ResolvedMapTheme } from '@/types/map';

export const PROTOMAPS_SOURCE_ID = 'protomaps';
export const BUILDINGS_3D_LAYER_ID = 'yourmaps-buildings-3d';
export const PROTOMAPS_ATTRIBUTION = `${APP_CONFIG.attribution} · MapLibre`;

export interface BuildProtomapsStyleOptions {
  theme: ResolvedMapTheme;
  assets: MapAssetsPaths;
  /**
   * - Native: absolute local filesystem path or `file://` URI to `.pmtiles`.
   * - Web: remote HTTP(S) `.pmtiles` URL, `pmtiles://...` URL, or FileSource key.
   * When omitted/empty, produces a valid fallback Protomaps background style with
   * zero network tile sources so MapLibre never crashes before packs are downloaded.
   */
  pmtilesSource?: string | null;
  platform: 'native' | 'web';
  /** Toggle visibility of the 3D extruded buildings layer (`minzoom: 15`). */
  buildings3D?: boolean;
  /** Protomaps label language code (defaults to `'en'`). */
  lang?: string;
  /**
   * Optional browser origin (e.g. `window.location.origin`) used on Web when
   * `assets` paths are root-relative (`/map-assets/...`), since MapLibre GL JS
   * requires absolute URLs for `sprite` and `glyphs`.
   */
  webOrigin?: string;
}

const DEFAULT_FALLBACK_FONT = 'NotoSansRegular';

function resolveWebAssetUrl(pathOrUrl: string, webOrigin?: string): string {
  if (!webOrigin || /^[a-z]+:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const cleanOrigin = webOrigin.replace(/\/+$/, '');
  const cleanPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${cleanOrigin}${cleanPath}`;
}

/**
 * Normalizes a `.pmtiles` source reference into a valid MapLibre vector source URL.
 * - Native strictly enforces `pmtiles://file:///absolute/path.pmtiles`.
 * - Web preserves `pmtiles://` or prefixes it onto HTTP(S) / FileSource keys.
 */
export function resolvePmtilesSourceUrl(
  pmtilesSource: string,
  platform: 'native' | 'web'
): string {
  const trimmed = pmtilesSource.trim();
  if (platform === 'native') {
    const withoutScheme = trimmed.startsWith('pmtiles://')
      ? trimmed.slice('pmtiles://'.length)
      : trimmed;
    return `pmtiles://${normalizeFileUri(withoutScheme)}`;
  }

  return trimmed.startsWith('pmtiles://') ? trimmed : `pmtiles://${trimmed}`;
}

function mapFontName(name: string, fontMap: Readonly<Record<string, string>>): string {
  if (fontMap[name]) {
    return fontMap[name];
  }
  // Map any unbundled non-Latin fallback fonts (e.g. Noto Sans Devanagari Regular v1)
  // to our bundled space-free NotoSansRegular so MapLibre never requests missing PBFs.
  if (/italic/i.test(name)) {
    return fontMap['Noto Sans Italic'] ?? 'NotoSansItalic';
  }
  if (/medium|bold|semibold/i.test(name)) {
    return fontMap['Noto Sans Medium'] ?? 'NotoSansMedium';
  }
  return fontMap['Noto Sans Regular'] ?? DEFAULT_FALLBACK_FONT;
}

/**
 * Recursively walks a MapLibre layout expression or value and normalizes
 * any `text-font` arrays or font-name strings to space-free local fontstacks.
 */
function rewriteFontValue(
  value: unknown,
  fontMap: Readonly<Record<string, string>>,
  insideTextFont: boolean
): unknown {
  if (typeof value === 'string') {
    return insideTextFont ? mapFontName(value, fontMap) : value;
  }

  if (Array.isArray(value)) {
    // Plain fontstack array (e.g. ["Noto Sans Regular"])
    if (insideTextFont && value.length > 0 && value.every((item) => typeof item === 'string')) {
      return normalizeProtomapsFontStack(
        value.map((f) => mapFontName(f, fontMap)),
        fontMap
      );
    }

    // MapLibre `["literal", ["Noto Sans Regular"]]` expression inside text-font
    if (
      insideTextFont &&
      value[0] === 'literal' &&
      Array.isArray(value[1]) &&
      value[1].every((item) => typeof item === 'string')
    ) {
      return [
        'literal',
        normalizeProtomapsFontStack(
          value[1].map((f) => mapFontName(f, fontMap)),
          fontMap
        ),
      ];
    }

    return value.map((item) => rewriteFontValue(item, fontMap, insideTextFont));
  }

  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const next: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(record)) {
      next[key] = rewriteFontValue(val, fontMap, insideTextFont || key === 'text-font');
    }
    return next;
  }

  return value;
}

function normalizeLayerFonts(
  layer: LayerSpecification,
  fontMap: Readonly<Record<string, string>>
): LayerSpecification {
  if (!('layout' in layer) || !layer.layout) {
    return layer;
  }
  return {
    ...layer,
    layout: rewriteFontValue(layer.layout, fontMap, false) as typeof layer.layout,
  } as LayerSpecification;
}

/**
 * Creates the 3D extruded buildings layer (`fill-extrusion`) backed by
 * Protomaps v4 `buildings` source-layer attributes (`height`, `min_height`, `kind`).
 * Gated at `minzoom: 15` with smooth zoom-in extrusion rise for mid-range GPU perf.
 */
export function createBuildings3DLayer(
  theme: ResolvedMapTheme,
  visible: boolean
): FillExtrusionLayerSpecification {
  return {
    id: BUILDINGS_3D_LAYER_ID,
    type: 'fill-extrusion',
    source: PROTOMAPS_SOURCE_ID,
    'source-layer': 'buildings',
    minzoom: 15,
    filter: ['in', ['get', 'kind'], ['literal', ['building', 'building_part']]],
    layout: {
      visibility: visible ? 'visible' : 'none',
    },
    paint: {
      'fill-extrusion-color': theme === 'dark' ? '#2a2f3a' : '#d6d2ca',
      'fill-extrusion-height': [
        'interpolate',
        ['linear'],
        ['zoom'],
        15,
        0,
        15.5,
        ['coalesce', ['get', 'height'], 8],
      ],
      'fill-extrusion-base': [
        'interpolate',
        ['linear'],
        ['zoom'],
        15,
        0,
        15.5,
        ['coalesce', ['get', 'min_height'], 0],
      ],
      'fill-extrusion-opacity': 0.92,
      'fill-extrusion-vertical-gradient': true,
    },
  };
}

/**
 * Builds an official Protomaps v4 MapLibre Style Specification (`light` or `dark`)
 * configured for 100% offline local assets (zero runtime network requests on native)
 * and optional 3D extruded buildings.
 */
export function buildProtomapsStyle(options: BuildProtomapsStyleOptions): StyleSpecification {
  const {
    theme,
    assets,
    pmtilesSource,
    platform,
    buildings3D = false,
    lang = 'en',
    webOrigin,
  } = options;

  const fontMap: Readonly<Record<string, string>> = {
    ...FONT_STACK_MAP,
    ...assets.fontStackMap,
  };

  const baseFlavor = namedFlavor(theme);
  const localFlavor: Flavor = {
    ...baseFlavor,
    regular: fontMap['Noto Sans Regular'] ?? 'NotoSansRegular',
    bold: fontMap['Noto Sans Medium'] ?? 'NotoSansMedium',
    italic: fontMap['Noto Sans Italic'] ?? 'NotoSansItalic',
  };

  const rawSprite = assets.spriteBaseUrl(theme);
  const rawGlyphs = assets.glyphsTemplate;

  const sprite =
    platform === 'web' ? resolveWebAssetUrl(rawSprite, webOrigin) : normalizeFileUri(rawSprite);
  const glyphs =
    platform === 'web' ? resolveWebAssetUrl(rawGlyphs, webOrigin) : normalizeFileUri(rawGlyphs);

  const hasTileSource = typeof pmtilesSource === 'string' && pmtilesSource.trim().length > 0;

  if (!hasTileSource) {
    // Valid empty Protomaps-styled canvas before offline packs are downloaded or picked.
    return {
      version: 8,
      name: `YourMaps Protomaps (${theme} - waiting for pack)`,
      sprite,
      glyphs,
      sources: {},
      layers: [
        {
          id: 'background',
          type: 'background',
          paint: {
            'background-color': localFlavor.water,
          },
        },
      ],
    };
  }

  const pmtilesUrl = resolvePmtilesSourceUrl(pmtilesSource, platform);
  const rawLayers = layers(PROTOMAPS_SOURCE_ID, localFlavor, { lang });
  const normalizedLayers = rawLayers.map((layer) => normalizeLayerFonts(layer, fontMap));

  const buildings3DLayer = createBuildings3DLayer(theme, buildings3D);

  // Insert 3D buildings right before symbol labels so road & POI labels float cleanly above towers.
  const firstSymbolIndex = normalizedLayers.findIndex((layer) => layer.type === 'symbol');
  const finalLayers: LayerSpecification[] =
    firstSymbolIndex >= 0
      ? [
          ...normalizedLayers.slice(0, firstSymbolIndex),
          buildings3DLayer,
          ...normalizedLayers.slice(firstSymbolIndex),
        ]
      : [...normalizedLayers, buildings3DLayer];

  return {
    version: 8,
    name: `YourMaps Protomaps (${theme})`,
    sprite,
    glyphs,
    sources: {
      [PROTOMAPS_SOURCE_ID]: {
        type: 'vector',
        url: pmtilesUrl,
        attribution: PROTOMAPS_ATTRIBUTION,
      },
    },
    layers: finalLayers,
  };
}
