import { requireOptionalNativeModule, type EventSubscription } from 'expo-modules-core';
import type {
  DecompressProgressEvent,
  YourMapsNativeModuleShape,
} from './src/YourMapsNative.types';

export type { DecompressProgressEvent, YourMapsNativeEvents, YourMapsNativeModuleShape } from './src/YourMapsNative.types';

const NativeYourMaps =
  requireOptionalNativeModule<YourMapsNativeModuleShape>('YourMapsNative');

/**
 * True when running inside a native Development/Production build that includes
 * the compiled `YourMapsNative` Expo Module and its Valhalla routing backend.
 * False on Web and inside Expo Go.
 */
export const isNativeRoutingAvailable: boolean = (() => {
  try {
    return NativeYourMaps ? Boolean(NativeYourMaps.isAvailable()) : false;
  } catch {
    return false;
  }
})();

function assertNativeModule(): YourMapsNativeModuleShape {
  if (!NativeYourMaps) {
    throw new Error(
      'YourMapsNative native module is unavailable. Offline Valhalla routing and native pack helpers require an Expo Development Build (not Expo Go or Web).'
    );
  }
  return NativeYourMaps;
}

export function isAvailable(): boolean {
  try {
    return NativeYourMaps ? Boolean(NativeYourMaps.isAvailable()) : false;
  } catch {
    return false;
  }
}

export async function initRouter(tarPath: string): Promise<boolean> {
  return assertNativeModule().initRouter(tarPath);
}

export async function route(requestJson: string): Promise<string> {
  return assertNativeModule().route(requestJson);
}

export async function traceRoute(requestJson: string): Promise<string> {
  return assertNativeModule().traceRoute(requestJson);
}

export async function disposeRouter(): Promise<void> {
  if (!NativeYourMaps) return;
  return NativeYourMaps.disposeRouter();
}

export async function gunzipFile(srcPath: string, destPath: string): Promise<string> {
  return assertNativeModule().gunzipFile(srcPath, destPath);
}

export async function unzipFile(srcPath: string, destDir: string): Promise<string> {
  return assertNativeModule().unzipFile(srcPath, destDir);
}

export async function sha256File(filePath: string): Promise<string> {
  return assertNativeModule().sha256File(filePath);
}

export async function excludeFromBackup(dirPath: string): Promise<boolean> {
  if (!NativeYourMaps) return false;
  return NativeYourMaps.excludeFromBackup(dirPath);
}

export function addDecompressProgressListener(
  listener: (event: DecompressProgressEvent) => void
): EventSubscription {
  if (NativeYourMaps && typeof NativeYourMaps.addListener === 'function') {
    return NativeYourMaps.addListener('onDecompressProgress', listener);
  }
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
