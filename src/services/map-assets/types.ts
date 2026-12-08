export type ProtomapsFlavor = 'light' | 'dark';

export interface MapAssetsPaths {
  /** Content-hash version of the installed Protomaps v4 asset bundle. */
  version: string;
  /**
   * Directory containing `light.{json,png}`, `light@2x.{json,png}`,
   * `dark.{json,png}`, and `dark@2x.{json,png}` (no trailing slash).
   * - Native: `file:///.../map-assets/sprites/v4`
   * - Web:    `/map-assets/sprites/v4`
   */
  spritesDir: string;
  /**
   * Convenience helper returning the MapLibre `sprite` URL (without extension)
   * for a given flavor (`light` | `dark`).
   */
  spriteBaseUrl: (flavor: ProtomapsFlavor) => string;
  /**
   * MapLibre `glyphs` URL template containing `{fontstack}` and `{range}`.
   * - Native: `file:///.../map-assets/glyphs/{fontstack}/{range}.pbf`
   * - Web:    `/map-assets/glyphs/{fontstack}/{range}.pbf`
   */
  glyphsTemplate: string;
  /**
   * Mapping from official Protomaps style font names (with spaces) to
   * normalized local fontstack folder names (no spaces) to avoid `file://`
   * URI-encoding edge cases on MapLibre Native.
   */
  fontStackMap: Readonly<Record<string, string>>;
  /** Whether the local asset bundle has been verified/extracted. */
  isBootstrapped: boolean;
}

export interface OfflineBundleEntry {
  encoding: 'utf8' | 'base64';
  data: string;
}

export interface OfflineAssetBundle {
  version: string;
  fontStackMap: Record<string, string>;
  files: Record<string, OfflineBundleEntry>;
}

export interface AssetManifest {
  version: string;
  source: string;
  spriteVersion: string;
  fontStackMap: Record<string, string>;
  glyphRanges: string[];
  totalBytes: number;
  spriteBytes: number;
  glyphBytes: number;
  fileCount: number;
  files: Record<string, { size: number; sha256: string }>;
}

export const FONT_STACK_MAP: Readonly<Record<string, string>> = {
  'Noto Sans Regular': 'NotoSansRegular',
  'Noto Sans Medium': 'NotoSansMedium',
  'Noto Sans Italic': 'NotoSansItalic',
} as const;

/**
 * Normalizes any local filesystem path or `file://` URI into a strict
 * three-slash `file:///...` URI without duplicate slashes or trailing slash,
 * as required by MapLibre Native on both iOS and Android.
 */
export function normalizeFileUri(rawUri: string): string {
  let stripped = rawUri.trim();
  if (stripped.startsWith('file://')) {
    stripped = stripped.slice('file://'.length);
  }
  // Collapse any duplicate slashes and ensure a single leading slash
  const cleanPath = `/${stripped.replace(/^\/+/, '').replace(/\/{2,}/g, '/')}`.replace(/\/+$/, '');
  return `file://${cleanPath}`;
}

/**
 * Rewrites official Protomaps `text-font` stack names (e.g. "Noto Sans Regular")
 * to their space-free local directory names (e.g. "NotoSansRegular").
 */
export function normalizeProtomapsFontStack(
  fonts: readonly string[],
  map: Readonly<Record<string, string>> = FONT_STACK_MAP
): string[] {
  return fonts.map((font) => map[font] ?? font.replace(/\s+/g, ''));
}
