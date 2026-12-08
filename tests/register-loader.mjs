import { register } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const HOOK_SOURCE = `
import { existsSync, statSync } from 'node:fs';
import { dirname, resolve as pathResolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = ${JSON.stringify(ROOT_DIR)};

const STUB_MODULES = {
  'react-native': 'export const Platform = { OS: "android", select: (o) => o.android ?? o.default }; export default { Platform };',
  'expo-modules-core': 'export function requireOptionalNativeModule() { return null; } export function requireNativeModule() { throw new Error("stub"); }',
  'expo-file-system': 'export class Directory { constructor(...p) { this.uri = p.join("/"); } } export class File { constructor(...p) { this.uri = p.join("/"); } } export const Paths = { document: { uri: "file:///tmp/yourmaps" }, cache: { uri: "file:///tmp/yourmaps-cache" } };',
  'expo-asset': 'export const Asset = {};',
  'expo-sqlite': 'export async function openDatabaseAsync() { throw new Error("stub"); }',
  'expo-speech': 'export function speak() {} export async function stop() {} export async function isSpeakingAsync() { return false; } export async function getAvailableVoicesAsync() { return []; }',
};

function resolveTsFile(basePath) {
  const candidates = [
    basePath,
    basePath + '.ts',
    basePath + '.tsx',
    basePath + '.js',
    basePath + '.mjs',
    pathResolve(basePath, 'index.ts'),
    pathResolve(basePath, 'index.tsx'),
    pathResolve(basePath, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (Object.prototype.hasOwnProperty.call(STUB_MODULES, specifier)) {
    return {
      url: 'stub:' + specifier,
      shortCircuit: true,
    };
  }

  if (specifier.startsWith('@/assets/')) {
    return {
      url: 'stub:json-asset',
      shortCircuit: true,
    };
  }

  if (specifier.startsWith('@/')) {
    const target = pathResolve(ROOT, 'src', specifier.slice(2));
    const found = resolveTsFile(target);
    if (found) {
      return { url: found, shortCircuit: true };
    }
  }

  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const parentDir = dirname(fileURLToPath(context.parentURL));
    const target = pathResolve(parentDir, specifier);
    const found = resolveTsFile(target);
    if (found) {
      return { url: found, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url === 'stub:json-asset') {
    return {
      format: 'module',
      source: 'export default { version: "test", files: {} };',
      shortCircuit: true,
    };
  }
  if (url.startsWith('stub:')) {
    const key = url.slice('stub:'.length);
    return {
      format: 'module',
      source: STUB_MODULES[key],
      shortCircuit: true,
    };
  }
  return nextLoad(url, context);
}
`;

register(`data:text/javascript;base64,${Buffer.from(HOOK_SOURCE).toString('base64')}`, import.meta.url);
