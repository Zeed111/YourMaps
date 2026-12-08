import { PACK_MANIFEST_URL } from '@/constants/config';
import type { PackManifest, PackProgressState } from '@/types/map';

import type { PackStateListener, WebPmtilesSource } from './types';

const LS_WEB_PMTILES_URL_KEY = 'yourmaps:web_pmtiles_url';

const listeners = new Set<PackStateListener>();

let localPmtilesFile: globalThis.File | null = null;
let webPmtilesSource: WebPmtilesSource | null = null;

function readSavedRemoteUrl(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(LS_WEB_PMTILES_URL_KEY);
  } catch {
    return null;
  }
}

function saveRemoteUrl(url: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (url) {
      window.localStorage.setItem(LS_WEB_PMTILES_URL_KEY, url);
    } else {
      window.localStorage.removeItem(LS_WEB_PMTILES_URL_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

let currentState: PackProgressState = {
  status: 'not_installed',
  bytesDownloaded: 0,
  bytesTotal: 0,
  extractProgress: 0,
  installedPaths: {},
};

function emit(partial: Partial<PackProgressState>): PackProgressState {
  currentState = {
    ...currentState,
    ...partial,
    installedPaths: partial.installedPaths
      ? { ...currentState.installedPaths, ...partial.installedPaths }
      : currentState.installedPaths,
  };
  for (const listener of listeners) {
    listener(currentState);
  }
  return currentState;
}

export function subscribePackState(listener: PackStateListener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export function getPackStateSnapshot(): PackProgressState {
  return currentState;
}

export async function getInstalledPackState(): Promise<PackProgressState> {
  if (webPmtilesSource) {
    return emit({
      status: 'installed',
      installedVersion: webPmtilesSource.kind === 'local-file' ? 'local-file' : 'remote-stream',
      installedPaths: { basemap: webPmtilesSource.url },
    });
  }

  const savedRemote = readSavedRemoteUrl();
  if (savedRemote) {
    webPmtilesSource = {
      kind: 'remote-url',
      url: savedRemote,
      label: savedRemote,
    };
    return emit({
      status: 'installed',
      installedVersion: 'remote-stream',
      installedPaths: { basemap: savedRemote },
    });
  }

  return emit({
    status: 'not_installed',
    installedPaths: {},
  });
}

export async function fetchPackManifest(
  manifestUrl: string = PACK_MANIFEST_URL
): Promise<PackManifest> {
  const response = await fetch(manifestUrl, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch pack manifest (HTTP ${response.status}).`);
  }
  const manifest = (await response.json()) as PackManifest;
  if (!manifest || !Array.isArray(manifest.artifacts)) {
    throw new Error('Invalid pack manifest format.');
  }
  return manifest;
}

export async function checkForUpdates(
  manifestUrl: string = PACK_MANIFEST_URL
): Promise<PackManifest> {
  const prevStatus = currentState.status;
  emit({ status: 'checking', errorMessage: undefined });
  try {
    const manifest = await fetchPackManifest(manifestUrl);
    const basemapArtifact = manifest.artifacts.find((a) => a.id === 'basemap');
    emit({
      status: prevStatus === 'checking' ? (webPmtilesSource ? 'installed' : 'not_installed') : prevStatus,
      availableVersion: manifest.version,
      bytesTotal: manifest.totalDownloadBytes,
      ...(basemapArtifact && !webPmtilesSource
        ? { installedPaths: { basemap: basemapArtifact.url } }
        : {}),
    });
    return manifest;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to reach pack manifest URL.';
    emit({
      status: webPmtilesSource ? 'installed' : 'not_installed',
      errorMessage: message,
    });
    throw error;
  }
}

export function setLocalPmtilesFile(file: globalThis.File): WebPmtilesSource {
  localPmtilesFile = file;
  const virtualUrl = `pmtiles://local-file/${encodeURIComponent(file.name)}`;
  webPmtilesSource = {
    kind: 'local-file',
    url: virtualUrl,
    label: file.name,
    sizeBytes: file.size,
  };
  emit({
    status: 'installed',
    installedVersion: `local:${file.name}`,
    bytesDownloaded: file.size,
    bytesTotal: file.size,
    errorMessage: undefined,
    installedPaths: { basemap: virtualUrl },
  });
  return webPmtilesSource;
}

export function getLocalPmtilesFile(): globalThis.File | null {
  return localPmtilesFile;
}

export function getWebPmtilesSource(): WebPmtilesSource | null {
  return webPmtilesSource;
}

export function setRemotePmtilesUrl(url: string): WebPmtilesSource {
  const trimmed = url.trim();
  localPmtilesFile = null;
  webPmtilesSource = {
    kind: 'remote-url',
    url: trimmed,
    label: trimmed,
  };
  saveRemoteUrl(trimmed);
  emit({
    status: 'installed',
    installedVersion: 'remote-stream',
    errorMessage: undefined,
    installedPaths: { basemap: trimmed },
  });
  return webPmtilesSource;
}

export function clearLocalPmtiles(): void {
  localPmtilesFile = null;
  webPmtilesSource = null;
  saveRemoteUrl(null);
  emit({
    status: 'not_installed',
    installedVersion: undefined,
    bytesDownloaded: 0,
    bytesTotal: 0,
    installedPaths: {},
  });
}

export async function downloadPacks(manifest?: PackManifest): Promise<PackProgressState> {
  const basemap = manifest?.artifacts.find((a) => a.id === 'basemap');
  if (basemap?.url) {
    setRemotePmtilesUrl(basemap.url);
    return currentState;
  }
  return emit({
    status: webPmtilesSource ? 'installed' : 'not_installed',
    errorMessage:
      'On Web, pick a local .pmtiles file or enter a remote PMTiles URL. Full offline Valhalla routing packs are native iOS/Android only.',
  });
}

export async function pauseDownload(): Promise<PackProgressState> {
  return currentState;
}

export async function resumeDownload(): Promise<PackProgressState> {
  return currentState;
}

export async function cancelDownload(): Promise<PackProgressState> {
  return currentState;
}

export async function deletePacks(): Promise<PackProgressState> {
  clearLocalPmtiles();
  return currentState;
}
