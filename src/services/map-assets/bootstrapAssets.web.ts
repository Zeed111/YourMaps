import manifestJson from '@/assets/map-assets/manifest.json';

import {
  FONT_STACK_MAP,
  type AssetManifest,
  type MapAssetsPaths,
  type ProtomapsFlavor,
} from './types';

const MANIFEST = manifestJson as AssetManifest;

const WEB_SPRITES_DIR = '/map-assets/sprites/v4';
const WEB_GLYPHS_TEMPLATE = '/map-assets/glyphs/{fontstack}/{range}.pbf';

const WEB_PATHS: MapAssetsPaths = {
  version: MANIFEST.version,
  spritesDir: WEB_SPRITES_DIR,
  spriteBaseUrl: (flavor: ProtomapsFlavor) => `${WEB_SPRITES_DIR}/${flavor}`,
  glyphsTemplate: WEB_GLYPHS_TEMPLATE,
  fontStackMap: { ...FONT_STACK_MAP, ...MANIFEST.fontStackMap },
  isBootstrapped: true,
};

/**
 * On Web, Protomaps v4 sprites and glyphs are served statically from
 * `public/map-assets/`, so assets are immediately ready without extraction.
 */
export function areMapAssetsReady(): boolean {
  return true;
}

export async function bootstrapMapAssets(): Promise<MapAssetsPaths> {
  return WEB_PATHS;
}

export function resetMapAssetsCache(): void {
  // No-op on web (static assets)
}
