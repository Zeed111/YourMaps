/**
 * Canonical shared TypeScript types for YourMaps.
 * Coordinates follow GeoJSON / MapLibre v11 `[longitude, latitude]` convention.
 */

export type LngLat = [number, number];

/** `[minLng, minLat, maxLng, maxLat]` */
export type BoundingBox = [number, number, number, number];

export type CameraMode = 'free' | 'follow' | 'compass3d';

export type MapThemePreference = 'auto' | 'light' | 'dark';

export type ResolvedMapTheme = 'light' | 'dark';

export type TrafficStatus =
  | 'disabled'
  | 'unconfigured'
  | 'connecting'
  | 'live'
  | 'zoom_in'
  | 'offline'
  | 'rate_limited';

/** Voice navigation language: English (`en`) or Tagalog/Taglish (`tl`). */
export type VoiceLanguage = 'en' | 'tl';

export type PlaceCategory =
  | 'gas'
  | 'food'
  | 'hospital'
  | 'pharmacy'
  | 'atm'
  | 'convenience'
  | 'parking'
  | 'transit'
  | 'mall'
  | 'lodging'
  | 'landmark'
  | 'other';

export interface PlaceResult {
  id: string;
  name: string;
  subtitle: string;
  category: PlaceCategory;
  barangay?: string;
  city?: string;
  province?: string;
  street?: string;
  lat: number;
  lon: number;
  plusCode: string;
  distanceMeters?: number;
  isDroppedPin?: boolean;
}

export type SavedListId = 'favorites' | 'home' | 'work' | (string & {});

export interface SavedPlace extends PlaceResult {
  listId: SavedListId;
  note?: string;
  savedAt: number;
}

export interface RecentSearch {
  id: string;
  query: string;
  place?: PlaceResult;
  timestamp: number;
}

/**
 * Travel modes tailored for daily Philippines navigation:
 * - `moto_small`: <400cc motorcycles (PH expressways banned; auto-avoids tolls/highways)
 * - `moto_big`: >=400cc big bikes (expressway-legal)
 */
export type TravelMode = 'car' | 'moto_small' | 'moto_big' | 'walk' | 'bike';

export interface RouteOptions {
  mode: TravelMode;
  avoidTolls: boolean;
  avoidFerries: boolean;
}

/**
 * Valhalla Odin maneuver type integer codes (0..38).
 * Reference: https://valhalla.github.io/valhalla/api/turn-by-turn/api-reference/#trip-legs-and-maneuvers
 */
export type ManeuverType =
  | 0
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | 26
  | 27
  | 28
  | 29
  | 30
  | 31
  | 32
  | 33
  | 34
  | 35
  | 36
  | 37
  | 38;

export interface ManeuverStep {
  index: number;
  type: ManeuverType;
  instruction: string;
  verbalPreTransition: string;
  verbalPostTransition: string;
  streetNames: string[];
  lengthMeters: number;
  durationSeconds: number;
  beginShapeIndex: number;
  endShapeIndex: number;
  toll?: boolean;
  ferry?: boolean;
  roundaboutExitCount?: number;
}

export interface RouteSummary {
  distanceMeters: number;
  durationSeconds: number;
  hasToll: boolean;
  hasFerry: boolean;
}

export interface ComputedRoute {
  id: string;
  summary: RouteSummary;
  coordinates: LngLat[];
  bbox: BoundingBox;
  steps: ManeuverStep[];
  mode: TravelMode;
}

export interface NavigationProgress {
  activeStepIndex: number;
  nextStepIndex: number | null;
  distanceToNextManeuverMeters: number;
  remainingDistanceMeters: number;
  remainingDurationSeconds: number;
  snappedCoord: LngLat;
  speedMps: number;
  isOffRoute: boolean;
  isRerouting: boolean;
  /** Tracks last spoken distance cue stage (e.g., 0=none, 1=500m, 2=200m, 3=50m, 4=now) */
  spokenAlertStage: number;
}

export type SheetMode = 'explore' | 'search' | 'place' | 'routePreview' | 'navigating';

export type SheetDetent = 'peek' | 'mid' | 'full';

export type PackArtifactId = 'basemap' | 'valhalla' | 'search';

export interface PackArtifactMeta {
  id: PackArtifactId;
  filename: string;
  extractedFilename: string;
  url: string;
  sha256: string;
  downloadBytes: number;
  extractedBytes: number;
  compressed: boolean;
}

export interface PackManifest {
  version: string;
  generatedAt: string;
  osmTimestamp: string;
  totalDownloadBytes: number;
  totalExtractedBytes: number;
  artifacts: PackArtifactMeta[];
}

export type PackStatus =
  | 'not_installed'
  | 'checking'
  | 'downloading'
  | 'paused'
  | 'verifying'
  | 'extracting'
  | 'installed'
  | 'error';

export interface InstalledPackPaths {
  basemap?: string;
  valhalla?: string;
  search?: string;
}

export interface PackProgressState {
  status: PackStatus;
  installedVersion?: string;
  availableVersion?: string;
  currentArtifact?: PackArtifactId | string;
  bytesDownloaded: number;
  bytesTotal: number;
  /** 0..1 progress while gunzipping an artifact */
  extractProgress: number;
  errorMessage?: string;
  availableDiskBytes?: number;
  installedPaths: InstalledPackPaths;
}

export interface UserLocation {
  lat: number;
  lon: number;
  accuracyMeters?: number;
  speedMps?: number;
  headingDegrees?: number;
  timestamp: number;
}

export interface CameraViewport {
  center: LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
  bounds?: BoundingBox;
}

export interface UserPreferences {
  themePreference: MapThemePreference;
  buildings3D: boolean;
  trafficEnabled: boolean;
  voiceEnabled: boolean;
  voiceLanguage: VoiceLanguage;
  defaultTravelMode: TravelMode;
  avoidTolls: boolean;
  avoidFerries: boolean;
}
