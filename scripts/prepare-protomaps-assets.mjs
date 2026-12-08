#!/usr/bin/env node
/**
 * Downloads official Protomaps v4 sprites (light & dark) and subsetted
 * Noto Sans PBF glyphs for Philippines (English + Tagalog/Spanish ñ + ₱)
 * from protomaps/basemaps-assets (CC0 / OFL — 100% free).
 *
 * Outputs:
 *   - assets/map-assets/sprites/v4/*
 *   - assets/map-assets/glyphs/{NotoSansRegular,NotoSansMedium,NotoSansItalic}/*.pbf
 *   - assets/map-assets/manifest.json
 *   - assets/map-assets/offline-bundle.json  (Metro-bundleable zero-config native bootstrap)
 *   - public/map-assets/**                   (Static mirror for Expo Web)
 */

import { createHash } from 'node:crypto';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_OUT_DIR = path.join(ROOT_DIR, 'assets', 'map-assets');
const PUBLIC_OUT_DIR = path.join(ROOT_DIR, 'public', 'map-assets');

const BASE_URLS = [
  'https://protomaps.github.io/basemaps-assets',
  'https://raw.githubusercontent.com/protomaps/basemaps-assets/main',
];

const SPRITE_FILES = [
  'light.json',
  'light.png',
  'light@2x.json',
  'light@2x.png',
  'dark.json',
  'dark.png',
  'dark@2x.json',
  'dark@2x.png',
];

/**
 * Normalize local fontstack folder names without spaces to avoid
 * URI-encoding edge cases on MapLibre Native `file://` URLs.
 */
const FONT_STACK_MAP = {
  'Noto Sans Regular': 'NotoSansRegular',
  'Noto Sans Medium': 'NotoSansMedium',
  'Noto Sans Italic': 'NotoSansItalic',
};

/**
 * Unicode glyph ranges covering:
 *  - 0-255: Basic Latin + Latin-1 Supplement (ñ, Ñ, é, °, etc.)
 *  - 256-511: Latin Extended-A
 *  - 512-767: Latin Extended-B
 *  - 768-1023: Combining Diacritical Marks + IPA/Spacing Modifiers
 *  - 8192-8447: General Punctuation + Currency Symbols (₱ U+20B1)
 *  - 8448-8703: Letterlike Symbols + Number Forms + Arrows
 */
const GLYPH_RANGES = [
  '0-255',
  '256-511',
  '512-767',
  '768-1023',
  '8192-8447',
  '8448-8703',
];

async function fetchWithFallback(remoteRelativePath) {
  const errors = [];
  for (const baseUrl of BASE_URLS) {
    const encodedPath = remoteRelativePath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const url = `${baseUrl}/${encodedPath}`;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0) {
          throw new Error('Empty response body');
        }
        return { buffer: buf, url };
      } catch (err) {
        errors.push(`${url} (attempt ${attempt}): ${err.message}`);
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, 400 * attempt));
        }
      }
    }
  }
  throw new Error(`Failed to fetch ${remoteRelativePath}:\n  ${errors.join('\n  ')}`);
}

async function writeToBothTargets(relativePosixPath, buffer) {
  const segments = relativePosixPath.split('/');
  for (const root of [ASSETS_OUT_DIR, PUBLIC_OUT_DIR]) {
    const dest = path.join(root, ...segments);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, buffer);
  }
}

async function main() {
  console.log('Preparing Protomaps v4 offline assets for YourMaps...');

  // Clean previous outputs so removed files don't linger
  await rm(ASSETS_OUT_DIR, { recursive: true, force: true });
  await rm(PUBLIC_OUT_DIR, { recursive: true, force: true });
  await mkdir(ASSETS_OUT_DIR, { recursive: true });
  await mkdir(PUBLIC_OUT_DIR, { recursive: true });

  const tasks = [];

  for (const file of SPRITE_FILES) {
    tasks.push({
      remotePath: `sprites/v4/${file}`,
      localPath: `sprites/v4/${file}`,
      isUtf8: file.endsWith('.json'),
    });
  }

  for (const [sourceFont, localFont] of Object.entries(FONT_STACK_MAP)) {
    for (const range of GLYPH_RANGES) {
      tasks.push({
        remotePath: `fonts/${sourceFont}/${range}.pbf`,
        localPath: `glyphs/${localFont}/${range}.pbf`,
        isUtf8: false,
      });
    }
  }

  // Fetch with bounded concurrency (6 at a time)
  const results = new Array(tasks.length);
  const CONCURRENCY = 6;
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const idx = nextIndex++;
      if (idx >= tasks.length) break;
      const task = tasks[idx];
      const { buffer, url } = await fetchWithFallback(task.remotePath);
      await writeToBothTargets(task.localPath, buffer);
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      results[idx] = {
        ...task,
        buffer,
        size: buffer.length,
        sha256,
        sourceUrl: url,
      };
      console.log(`  [ok] ${task.localPath} (${(buffer.length / 1024).toFixed(1)} KB)`);
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

  // Deterministic content version hash across all files
  const versionHasher = createHash('sha256');
  const manifestFiles = {};
  const bundleFiles = {};
  let totalBytes = 0;
  let spriteBytes = 0;
  let glyphBytes = 0;

  for (const item of results) {
    totalBytes += item.size;
    if (item.localPath.startsWith('sprites/')) {
      spriteBytes += item.size;
    } else {
      glyphBytes += item.size;
    }

    versionHasher.update(`${item.localPath}:${item.sha256}\n`);

    manifestFiles[item.localPath] = {
      size: item.size,
      sha256: item.sha256,
    };

    bundleFiles[item.localPath] = item.isUtf8
      ? { encoding: 'utf8', data: item.buffer.toString('utf8') }
      : { encoding: 'base64', data: item.buffer.toString('base64') };
  }

  const version = `pm-v4-${versionHasher.digest('hex').slice(0, 12)}`;

  const manifest = {
    version,
    source: 'protomaps/basemaps-assets',
    spriteVersion: 'v4',
    fontStackMap: FONT_STACK_MAP,
    glyphRanges: GLYPH_RANGES,
    totalBytes,
    spriteBytes,
    glyphBytes,
    fileCount: results.length,
    files: manifestFiles,
  };

  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  await writeToBothTargets('manifest.json', Buffer.from(manifestJson, 'utf8'));

  const bundlePayload = {
    version,
    fontStackMap: FONT_STACK_MAP,
    files: bundleFiles,
  };
  const bundleJson = JSON.stringify(bundlePayload);
  const bundlePath = path.join(ASSETS_OUT_DIR, 'offline-bundle.json');
  await writeFile(bundlePath, bundleJson, 'utf8');

  console.log('\nProtomaps v4 assets ready:');
  console.log(`  Version:       ${version}`);
  console.log(`  Files:         ${results.length}`);
  console.log(`  Sprites size:  ${(spriteBytes / 1024).toFixed(1)} KB`);
  console.log(`  Glyphs size:   ${(glyphBytes / 1024).toFixed(1)} KB`);
  console.log(`  Raw total:     ${(totalBytes / 1024).toFixed(1)} KB (${(totalBytes / (1024 * 1024)).toFixed(2)} MB)`);
  console.log(`  Bundle JSON:   ${(Buffer.byteLength(bundleJson, 'utf8') / 1024).toFixed(1)} KB`);
  console.log(`  Written to:    assets/map-assets/ & public/map-assets/`);
}

main().catch((err) => {
  console.error('\nError preparing Protomaps assets:', err);
  process.exitCode = 1;
});
