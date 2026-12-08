import type { EventSubscription } from 'expo-modules-core';
import type { DecompressProgressEvent } from './src/YourMapsNative.types';

export type { DecompressProgressEvent, YourMapsNativeEvents, YourMapsNativeModuleShape } from './src/YourMapsNative.types';

/**
 * Offline native Valhalla routing is not available on Web.
 */
export const isNativeRoutingAvailable = false;

export function isAvailable(): boolean {
  return false;
}

export async function initRouter(_tarPath: string): Promise<boolean> {
  return false;
}

export async function route(_requestJson: string): Promise<string> {
  throw new Error('Offline Valhalla routing is only available on native iOS and Android builds.');
}

export async function traceRoute(_requestJson: string): Promise<string> {
  throw new Error('Offline Valhalla map-matching is only available on native iOS and Android builds.');
}

export async function disposeRouter(): Promise<void> {
  // No-op on web
}

export async function gunzipFile(_srcPath: string, _destPath: string): Promise<string> {
  throw new Error('Native streaming gunzipFile is not available on Web.');
}

export async function unzipFile(_srcPath: string, _destDir: string): Promise<string> {
  throw new Error('Native streaming unzipFile is not available on Web.');
}

export async function sha256File(_filePath: string): Promise<string> {
  throw new Error('Native sha256File is not available on Web.');
}

export async function excludeFromBackup(_dirPath: string): Promise<boolean> {
  return false;
}

export function addDecompressProgressListener(
  _listener: (event: DecompressProgressEvent) => void
): EventSubscription {
  return { remove: () => {} };
}

export default {
  isNativeRoutingAvailable,
  isAvailable,
  initRouter,
  route,
  traceRoute,
  disposeRouter,
  gunzipFile,
  unzipFile,
  sha256File,
  excludeFromBackup,
  addDecompressProgressListener,
};
