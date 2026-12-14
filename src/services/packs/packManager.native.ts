import {
  Directory,
  DownloadTask,
  File,
  Paths,
  type DownloadPauseState,
} from 'expo-file-system';

import {
  MIN_FREE_DISK_BYTES,
  PACK_DIRS,
  PACK_FILENAMES,
  PACK_MANIFEST_URL,
} from '@/constants/config';
import { normalizeFileUri } from '@/services/map-assets';
import { resetRouterInstance } from '@/services/routing';
import {
  getKvItem,
  KV_PACK_PAUSE_KEY,
  KV_PACK_STATE_KEY,
  removeKvItem,
  setKvItem,
} from '@/services/storage';
import type {
  InstalledPackPaths,
  PackArtifactId,
  PackArtifactMeta,
  PackManifest,
  PackProgressState,
} from '@/types/map';

import {
  addDecompressProgressListener,
  excludeFromBackup,
  gunzipFile,
  isAvailable,
  sha256File,
} from '../../../modules/yourmaps-native';
import type { PackStateListener, PersistedPackMeta, WebPmtilesSource } from './types';

interface PersistedPauseRecord {
  version: string;
  artifactId: PackArtifactId;
  completedBytesBefore: number;
  totalBytes: number;
  pauseState: DownloadPauseState;
}

const listeners = new Set<PackStateListener>();

let currentState: PackProgressState = {
  status: 'not_installed',
  bytesDownloaded: 0,
  bytesTotal: 0,
  extractProgress: 0,
  installedPaths: {},
};

let activeDownloadTask: DownloadTask | null = null;
let activeManifest: PackManifest | null = null;
let activeArtifactId: PackArtifactId | null = null;
let activeCompletedBytesBefore = 0;
let pauseRequested = false;
let cancelRequested = false;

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

function getPacksDirectory(): Directory {
  return new Directory(Paths.document, PACK_DIRS.packs);
}

function ensurePacksDirectory(): Directory {
  const dir = getPacksDirectory();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function stripFileScheme(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

function resolveInstalledPaths(packsDir: Directory): InstalledPackPaths {
  const basemapFile = new File(packsDir, PACK_FILENAMES.basemap);
  const valhallaFile = new File(packsDir, PACK_FILENAMES.valhallaTar);
  const searchFile = new File(packsDir, PACK_FILENAMES.searchDb);

  const paths: InstalledPackPaths = {};
  if (basemapFile.exists && basemapFile.size > 0) {
    paths.basemap = normalizeFileUri(basemapFile.uri);
  }
  if (valhallaFile.exists && valhallaFile.size > 0) {
    paths.valhalla = normalizeFileUri(valhallaFile.uri);
  }
  if (searchFile.exists && searchFile.size > 0) {
    paths.search = normalizeFileUri(searchFile.uri);
  }
  return paths;
}

async function readPersistedMeta(): Promise<PersistedPackMeta | null> {
  const raw = await getKvItem(KV_PACK_STATE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PersistedPackMeta;
  } catch {
    return null;
  }
}

async function writePersistedMeta(meta: PersistedPackMeta): Promise<void> {
  await setKvItem(KV_PACK_STATE_KEY, JSON.stringify(meta));
}

async function readPauseRecord(): Promise<PersistedPauseRecord | null> {
  const raw = await getKvItem(KV_PACK_PAUSE_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PersistedPauseRecord;
  } catch {
    return null;
  }
}

async function writePauseRecord(record: PersistedPauseRecord): Promise<void> {
  await setKvItem(KV_PACK_PAUSE_KEY, JSON.stringify(record));
}

async function clearPauseRecord(): Promise<void> {
  await removeKvItem(KV_PACK_PAUSE_KEY);
}

async function computeFileSha256(file: File): Promise<string> {
  if (isAvailable()) {
    return (await sha256File(stripFileScheme(file.uri))).toLowerCase();
  }
  return (await file.digest('SHA-256')).toLowerCase();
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
  const packsDir = ensurePacksDirectory();
  // Best-effort App Store Guideline 2.23 compliance on iOS (no-op on Android)
  void excludeFromBackup(stripFileScheme(packsDir.uri)).catch(() => {});

  const installedPaths = resolveInstalledPaths(packsDir);
  const meta = await readPersistedMeta();
  const pauseRecord = await readPauseRecord();
  const availableDiskBytes = Paths.availableDiskSpace;

  const hasBasemap = Boolean(installedPaths.basemap);
  const hasAllCore = Boolean(installedPaths.basemap && installedPaths.search);

  let status: PackProgressState['status'] = 'not_installed';
  if (pauseRecord && !hasAllCore) {
    status = 'paused';
  } else if (hasBasemap) {
    status = 'installed';
  }

  return emit({
    status,
    installedVersion: meta?.version,
    availableDiskBytes,
    installedPaths,
    bytesDownloaded: pauseRecord ? pauseRecord.completedBytesBefore : 0,
    bytesTotal: pauseRecord ? pauseRecord.totalBytes : currentState.bytesTotal,
    currentArtifact: pauseRecord?.artifactId,
    errorMessage: undefined,
  });
}

export async function fetchPackManifest(manifestUrl: string = PACK_MANIFEST_URL): Promise<PackManifest> {
  const response = await fetch(manifestUrl, {
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch pack manifest (HTTP ${response.status}).`);
  }
  const manifest = (await response.json()) as PackManifest;
  if (!manifest || !Array.isArray(manifest.artifacts) || manifest.artifacts.length === 0) {
    throw new Error('Pack manifest is invalid or contains no artifacts.');
  }
  activeManifest = manifest;
  return manifest;
}

export async function checkForUpdates(manifestUrl: string = PACK_MANIFEST_URL): Promise<PackManifest> {
  const previousStatus = currentState.status;
  emit({ status: 'checking', errorMessage: undefined });
  try {
    const manifest = await fetchPackManifest(manifestUrl);
    const state = await getInstalledPackState();
    emit({
      ...state,
      availableVersion: manifest.version,
      bytesTotal: manifest.totalDownloadBytes,
      status: state.status === 'checking' ? previousStatus : state.status,
    });
    return manifest;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to check pack updates.';
    emit({
      status: previousStatus === 'checking' ? 'error' : previousStatus,
      errorMessage: message,
    });
    throw error;
  }
}

export async function downloadPacks(manifestInput?: PackManifest): Promise<PackProgressState> {
  pauseRequested = false;
  cancelRequested = false;

  const packsDir = ensurePacksDirectory();
  await excludeFromBackup(stripFileScheme(packsDir.uri)).catch(() => {});

  const availableDiskBytes = Paths.availableDiskSpace;
  if (availableDiskBytes > 0 && availableDiskBytes < MIN_FREE_DISK_BYTES) {
    const needGb = (MIN_FREE_DISK_BYTES / 1024 ** 3).toFixed(1);
    const availGb = (availableDiskBytes / 1024 ** 3).toFixed(1);
    const message = `Not enough free storage (${availGb} GB free; at least ${needGb} GB required for offline Philippines packs).`;
    emit({ status: 'error', errorMessage: message, availableDiskBytes });
    throw new Error(message);
  }

  const manifest = manifestInput ?? activeManifest ?? (await fetchPackManifest());
  activeManifest = manifest;

  const persistedMeta = await readPersistedMeta();
  const completedSet = new Set<PackArtifactId>(
    persistedMeta?.version === manifest.version ? persistedMeta.completedArtifacts : []
  );

  // Order strictly: basemap -> valhalla -> search (sequential to minimize peak disk usage)
  const orderedArtifacts: PackArtifactMeta[] = [...manifest.artifacts].sort((a, b) => {
    const order: Record<PackArtifactId, number> = { basemap: 0, valhalla: 1, search: 2 };
    return (order[a.id] ?? 99) - (order[b.id] ?? 99);
  });

  const totalDownloadBytes = orderedArtifacts.reduce((sum, item) => sum + item.downloadBytes, 0);
  let completedDownloadBytes = 0;

  emit({
    status: 'downloading',
    availableVersion: manifest.version,
    bytesDownloaded: 0,
    bytesTotal: totalDownloadBytes,
    extractProgress: 0,
    errorMessage: undefined,
    availableDiskBytes,
  });

  const savedPause = await readPauseRecord();

  try {
    for (const artifact of orderedArtifacts) {
      if (cancelRequested) {
        return getInstalledPackState();
      }

      const finalFile = new File(packsDir, artifact.extractedFilename);
      if (completedSet.has(artifact.id) && finalFile.exists && finalFile.size > 0) {
        completedDownloadBytes += artifact.downloadBytes;
        emit({
          bytesDownloaded: completedDownloadBytes,
          installedPaths: resolveInstalledPaths(packsDir),
        });
        continue;
      }

      const downloadTarget = new File(packsDir, artifact.filename);
      activeArtifactId = artifact.id;
      activeCompletedBytesBefore = completedDownloadBytes;

      emit({
        status: 'downloading',
        currentArtifact: artifact.id,
        bytesDownloaded: completedDownloadBytes,
        bytesTotal: totalDownloadBytes,
        extractProgress: 0,
      });

      const progressOptions = {
        onProgress: ({ bytesWritten }: { bytesWritten: number; totalBytes: number }) => {
          emit({
            status: 'downloading',
            currentArtifact: artifact.id,
            bytesDownloaded: Math.min(totalDownloadBytes, completedDownloadBytes + bytesWritten),
            bytesTotal: totalDownloadBytes,
          });
        },
      };

      let task: DownloadTask;
      if (
        savedPause &&
        savedPause.version === manifest.version &&
        savedPause.artifactId === artifact.id
      ) {
        task = DownloadTask.fromSavable(savedPause.pauseState, progressOptions);
        activeDownloadTask = task;
        await clearPauseRecord();
        const resumedFile = await task.resumeAsync();
        activeDownloadTask = null;
        if (!resumedFile) {
          // Paused again cleanly
          return currentState;
        }
      } else {
        if (downloadTarget.exists) {
          downloadTarget.delete();
        }
        task = File.createDownloadTask(artifact.url, downloadTarget, progressOptions);
        activeDownloadTask = task;
        const downloadedFile = await task.downloadAsync();
        activeDownloadTask = null;
        if (!downloadedFile) {
          // Task was paused
          return currentState;
        }
      }

      if (pauseRequested) {
        return currentState;
      }
      if (cancelRequested) {
        if (downloadTarget.exists) downloadTarget.delete();
        return getInstalledPackState();
      }

      completedDownloadBytes += artifact.downloadBytes;

      // Verify SHA-256 checksum if provided by manifest
      if (artifact.sha256 && artifact.sha256.trim().length === 64) {
        emit({
          status: 'verifying',
          currentArtifact: artifact.id,
          bytesDownloaded: completedDownloadBytes,
        });
        const actualHash = await computeFileSha256(downloadTarget);
        if (actualHash !== artifact.sha256.toLowerCase()) {
          if (downloadTarget.exists) downloadTarget.delete();
          throw new Error(
            `Checksum mismatch for ${artifact.filename} (expected ${artifact.sha256.slice(0, 12)}..., got ${actualHash.slice(0, 12)}...).`
          );
        }
      }

      // Stream-extract compressed archives (.gz) using native 64 KB buffer & immediately delete archive
      if (artifact.compressed) {
        if (artifact.id === 'valhalla') {
          await resetRouterInstance().catch(() => {});
        }
        emit({
          status: 'extracting',
          currentArtifact: artifact.id,
          extractProgress: 0,
        });

        const sub = addDecompressProgressListener((event) => {
          emit({
            status: 'extracting',
            currentArtifact: artifact.id,
            extractProgress: Math.max(0, Math.min(1, event.progress)),
          });
        });

        try {
          await gunzipFile(stripFileScheme(downloadTarget.uri), stripFileScheme(finalFile.uri));
        } finally {
          sub.remove();
          // Delete compressed .gz immediately after extraction (or failure) to reclaim ~320 MB
          if (downloadTarget.exists) {
            downloadTarget.delete();
          }
        }
      }

      completedSet.add(artifact.id);
      await writePersistedMeta({
        version: manifest.version,
        installedAt: Date.now(),
        completedArtifacts: Array.from(completedSet),
      });

      emit({
        installedPaths: resolveInstalledPaths(packsDir),
        extractProgress: 1,
        availableDiskBytes: Paths.availableDiskSpace,
      });
    }

    activeArtifactId = null;
    await clearPauseRecord();

    return emit({
      status: 'installed',
      installedVersion: manifest.version,
      availableVersion: manifest.version,
      currentArtifact: undefined,
      bytesDownloaded: totalDownloadBytes,
      bytesTotal: totalDownloadBytes,
      extractProgress: 1,
      errorMessage: undefined,
      availableDiskBytes: Paths.availableDiskSpace,
      installedPaths: resolveInstalledPaths(packsDir),
    });
  } catch (error) {
    activeDownloadTask = null;
    if (pauseRequested) {
      return currentState;
    }
    if (cancelRequested) {
      return getInstalledPackState();
    }
    const message = error instanceof Error ? error.message : 'Offline pack download failed.';
    emit({
      status: 'error',
      errorMessage: message,
      availableDiskBytes: Paths.availableDiskSpace,
    });
    throw error;
  }
}

export async function pauseDownload(): Promise<PackProgressState> {
  if (!activeDownloadTask || !activeArtifactId || !activeManifest) {
    return currentState;
  }
  pauseRequested = true;
  await activeDownloadTask.pauseAsync();
  const pauseState = activeDownloadTask.savable();
  await writePauseRecord({
    version: activeManifest.version,
    artifactId: activeArtifactId,
    completedBytesBefore: activeCompletedBytesBefore,
    totalBytes: currentState.bytesTotal,
    pauseState,
  });
  activeDownloadTask = null;

  return emit({
    status: 'paused',
    currentArtifact: activeArtifactId,
  });
}

export async function resumeDownload(manifest?: PackManifest): Promise<PackProgressState> {
  return downloadPacks(manifest);
}

export async function cancelDownload(): Promise<PackProgressState> {
  cancelRequested = true;
  pauseRequested = false;
  if (activeDownloadTask) {
    activeDownloadTask.cancel();
    activeDownloadTask = null;
  }
  activeArtifactId = null;
  await clearPauseRecord();

  // Remove any leftover compressed archives
  const packsDir = getPacksDirectory();
  if (packsDir.exists) {
    for (const tempName of [PACK_FILENAMES.valhallaArchive, PACK_FILENAMES.searchDbArchive]) {
      const f = new File(packsDir, tempName);
      if (f.exists) f.delete();
    }
  }
  return getInstalledPackState();
}

export async function deletePacks(): Promise<PackProgressState> {
  await cancelDownload();
  await resetRouterInstance().catch(() => {});
  const packsDir = getPacksDirectory();
  if (packsDir.exists) {
    packsDir.delete();
  }
  await removeKvItem(KV_PACK_STATE_KEY);
  await clearPauseRecord();

  return emit({
    status: 'not_installed',
    installedVersion: undefined,
    currentArtifact: undefined,
    bytesDownloaded: 0,
    bytesTotal: 0,
    extractProgress: 0,
    errorMessage: undefined,
    availableDiskBytes: Paths.availableDiskSpace,
    installedPaths: {},
  });
}

// Web-only helpers (no-op on native so cross-platform UI shares one module shape)
export function setLocalPmtilesFile(_file: unknown): WebPmtilesSource | null {
  return null;
}

export function getLocalPmtilesFile(): unknown | null {
  return null;
}

export function getWebPmtilesSource(): WebPmtilesSource | null {
  return null;
}

export function setRemotePmtilesUrl(_url: string): WebPmtilesSource | null {
  return null;
}

export function clearLocalPmtiles(): void {
  // No-op on native
}
