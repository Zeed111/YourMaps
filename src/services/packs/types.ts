import type { PackArtifactId, PackProgressState } from '@/types/map';

export type PackStateListener = (state: PackProgressState) => void;

export interface PersistedPackMeta {
  version: string;
  installedAt: number;
  completedArtifacts: PackArtifactId[];
}

export interface WebPmtilesSource {
  kind: 'local-file' | 'remote-url';
  /** Virtual `pmtiles://local-file/...` or `https://...pmtiles` URI */
  url: string;
  label: string;
  sizeBytes?: number;
}
