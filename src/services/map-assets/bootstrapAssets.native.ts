import { Directory, File, Paths } from 'expo-file-system';

import manifestJson from '@/assets/map-assets/manifest.json';

import {
  FONT_STACK_MAP,
  normalizeFileUri,
  type AssetManifest,
  type MapAssetsPaths,
  type OfflineAssetBundle,
  type ProtomapsFlavor,
} from './types';

const MANIFEST = manifestJson as AssetManifest;
const ASSETS_DIR_NAME = 'map-assets';
const VERSION_MARKER_FILE = '.version';

let cachedPaths: MapAssetsPaths | null = null;
let inFlightBootstrap: Promise<MapAssetsPaths> | null = null;

function getAssetsDirectory(): Directory {
  return new Directory(Paths.document, ASSETS_DIR_NAME);
}

function buildPaths(assetsDir: Directory, version: string): MapAssetsPaths {
  const baseUri = normalizeFileUri(assetsDir.uri);
  const spritesDir = `${baseUri}/sprites/v4`;
  const glyphsTemplate = `${baseUri}/glyphs/{fontstack}/{range}.pbf`;
  const fontStackMap = { ...FONT_STACK_MAP, ...MANIFEST.fontStackMap };

  return {
    version,
    spritesDir,
    spriteBaseUrl: (flavor: ProtomapsFlavor) => `${spritesDir}/${flavor}`,
    glyphsTemplate,
    fontStackMap,
    isBootstrapped: true,
  };
}

function hasSentinelFiles(assetsDir: Directory): boolean {
  const lightSprite = new File(assetsDir, 'sprites', 'v4', 'light.json');
  const darkSprite = new File(assetsDir, 'sprites', 'v4', 'dark.json');
  const primaryGlyph = new File(assetsDir, 'glyphs', 'NotoSansRegular', '0-255.pbf');
  return lightSprite.exists && darkSprite.exists && primaryGlyph.exists;
}

/**
 * Synchronous check indicating whether the current version of Protomaps v4
 * offline assets is already extracted to app document storage.
 */
export function areMapAssetsReady(): boolean {
  try {
    const assetsDir = getAssetsDirectory();
    const versionFile = new File(assetsDir, VERSION_MARKER_FILE);
    if (!versionFile.exists) {
      return false;
    }
    const installedVersion = versionFile.textSync().trim();
    return installedVersion === MANIFEST.version && hasSentinelFiles(assetsDir);
  } catch {
    return false;
  }
}

async function performBootstrap(): Promise<MapAssetsPaths> {
  const assetsDir = getAssetsDirectory();
  const versionFile = new File(assetsDir, VERSION_MARKER_FILE);

  // Fast path: already extracted for this exact asset version.
  // Avoids loading offline-bundle.json into JS memory on subsequent launches.
  if (versionFile.exists) {
    try {
      const installedVersion = (await versionFile.text()).trim();
      if (installedVersion === MANIFEST.version && hasSentinelFiles(assetsDir)) {
        const paths = buildPaths(assetsDir, installedVersion);
        cachedPaths = paths;
        return paths;
      }
    } catch {
      // Fall through to clean extraction
    }
  }

  assetsDir.create({ intermediates: true, idempotent: true });

  // Lazy-require the Metro-bundled JSON payload only on first launch or upgrade.
  const bundle = require('@/assets/map-assets/offline-bundle.json') as OfflineAssetBundle;

  const entries = Object.entries(bundle.files);
  for (const [relativePosixPath, entry] of entries) {
    const segments = relativePosixPath.split('/').filter(Boolean);
    const targetFile = new File(assetsDir, ...segments);
    targetFile.create({ intermediates: true, overwrite: true });
    await targetFile.write(entry.data, { encoding: entry.encoding });
  }

  // Write the version marker LAST so interrupted runs cleanly re-extract.
  versionFile.create({ intermediates: true, overwrite: true });
  await versionFile.write(bundle.version, { encoding: 'utf8' });

  const paths = buildPaths(assetsDir, bundle.version);
  cachedPaths = paths;
  return paths;
}

/**
 * Ensures official Protomaps v4 sprites (light/dark) and subsetted PH Noto Sans
 * PBF glyphs exist on local storage under `Paths.document/map-assets/`, and
 * returns normalized three-slash `file:///` URIs ready for MapLibre Native.
 */
export async function bootstrapMapAssets(): Promise<MapAssetsPaths> {
  if (cachedPaths) {
    return cachedPaths;
  }
  if (!inFlightBootstrap) {
    inFlightBootstrap = performBootstrap().finally(() => {
      inFlightBootstrap = null;
    });
  }
  return inFlightBootstrap;
}

/**
 * Clears the in-memory memoized paths (useful for tests or manual repair).
 */
export function resetMapAssetsCache(): void {
  cachedPaths = null;
  inFlightBootstrap = null;
}
