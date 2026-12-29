import type { StyleSpecification } from '@maplibre/maplibre-gl-style-spec';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';

import type { MapAssetsPaths } from '@/services/map-assets';
import type {
  BoundingBox,
  CameraMode,
  ComputedRoute,
  LngLat,
  PlaceResult,
  ResolvedMapTheme,
  SavedPlace,
  UserLocation,
} from '@/types/map';

export interface CameraPadding {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface EaseToOptions {
  center?: LngLat;
  zoom?: number;
  pitch?: number;
  bearing?: number;
  duration?: number;
  padding?: CameraPadding;
}

export interface CameraChangeEvent {
  center: LngLat;
  zoom: number;
  bearing: number;
  pitch: number;
  bounds: BoundingBox;
}

export interface MapCanvasHandle {
  flyTo: (center: LngLat, zoom?: number, pitch?: number, bearing?: number) => void;
  easeTo: (options: EaseToOptions) => void;
  fitBounds: (bbox: BoundingBox, padding?: number | CameraPadding) => void;
  resetNorth: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

export interface MapCanvasProps {
  /** Pre-built style override (optional). If omitted, built automatically via `buildProtomapsStyle`. */
  styleObject?: StyleSpecification;
  theme: ResolvedMapTheme;
  buildings3D: boolean;
  /** Live traffic vector tile URL template (`null` when disabled, offline, or unconfigured). */
  trafficTileUrl?: string | null;
  /** Monotonic key incremented only on reconnect / long sleep resume to flush failed tile slots. */
  trafficSessionKey?: number;
  /** Local `.pmtiles` file path (native) or HTTP(S) / `pmtiles://` URL (web). */
  pmtilesSource?: string | null;
  /** Optional browser `File` object for offline local `.pmtiles` playback on Web. */
  localPmtilesFile?: File | null;
  assets: MapAssetsPaths | null;

  cameraMode: CameraMode;
  userLocation?: UserLocation | null;
  userHeading?: number | null;

  routes: ComputedRoute[];
  activeRouteIndex: number;
  selectedPlace: PlaceResult | null;
  searchResults: PlaceResult[];
  savedPlaces: SavedPlace[];

  /** Dynamic bottom inset (e.g. persistent bottom sheet height) for camera centering & ornaments. */
  bottomPadding?: number;
  topPadding?: number;

  onPressMap?: (coord: LngLat) => void;
  onLongPressMap?: (coord: LngLat) => void;
  onSelectPlace?: (place: PlaceResult) => void;
  onCameraChange?: (event: CameraChangeEvent) => void;
  onUserDragStart?: () => void;
  onSelectRouteIndex?: (index: number) => void;
}

export const MAP_OVERLAY_IDS = {
  altRoutesSource: 'yourmaps-alt-routes-src',
  altRoutesCasingLayer: 'yourmaps-alt-routes-casing',
  altRoutesLineLayer: 'yourmaps-alt-routes-line',

  activeRouteSource: 'yourmaps-active-route-src',
  activeRouteCasingLayer: 'yourmaps-active-route-casing',
  activeRouteLineLayer: 'yourmaps-active-route-line',

  savedPlacesSource: 'yourmaps-saved-places-src',
  savedPlacesLayer: 'yourmaps-saved-places-circle',

  searchResultsSource: 'yourmaps-search-results-src',
  searchResultsLayer: 'yourmaps-search-results-circle',

  selectedPlaceSource: 'yourmaps-selected-place-src',
  selectedPlaceHaloLayer: 'yourmaps-selected-place-halo',
  selectedPlacePinLayer: 'yourmaps-selected-place-pin',

  userHeadingSource: 'yourmaps-user-heading-src',
  userHeadingLayer: 'yourmaps-user-heading-cone',

  userLocationSource: 'yourmaps-user-location-src',
  userLocationAccuracyLayer: 'yourmaps-user-location-halo',
  userLocationDotLayer: 'yourmaps-user-location-dot',
} as const;

export const ROUTE_COLORS = {
  activeCasing: '#1A56DB',
  activeLine: '#3B82F6',
  altCasingLight: '#64748B',
  altLineLight: '#94A3B8',
  altCasingDark: '#475569',
  altLineDark: '#64748B',
} as const;

export function normalizePadding(
  padding?: number | CameraPadding,
  defaultBottom = 0,
  defaultTop = 0
): Required<CameraPadding> {
  if (typeof padding === 'number') {
    return { top: padding, right: padding, bottom: padding, left: padding };
  }
  return {
    top: padding?.top ?? defaultTop,
    right: padding?.right ?? 24,
    bottom: padding?.bottom ?? defaultBottom,
    left: padding?.left ?? 24,
  };
}

export function buildAlternativeRoutesGeoJSON(
  routes: ComputedRoute[],
  activeRouteIndex: number
): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = [];
  routes.forEach((route, index) => {
    if (index === activeRouteIndex || route.coordinates.length < 2) {
      return;
    }
    features.push({
      type: 'Feature',
      id: index,
      properties: {
        routeIndex: index,
        routeId: route.id,
      },
      geometry: {
        type: 'LineString',
        coordinates: route.coordinates,
      },
    });
  });
  return { type: 'FeatureCollection', features };
}

export function buildActiveRouteGeoJSON(
  routes: ComputedRoute[],
  activeRouteIndex: number
): FeatureCollection<LineString> {
  const active = routes[activeRouteIndex];
  if (!active || active.coordinates.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: activeRouteIndex,
        properties: {
          routeIndex: activeRouteIndex,
          routeId: active.id,
        },
        geometry: {
          type: 'LineString',
          coordinates: active.coordinates,
        },
      },
    ],
  };
}

export function buildPlacesGeoJSON(places: readonly PlaceResult[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: places.map((place) => ({
      type: 'Feature',
      properties: {
        placeId: place.id,
        name: place.name,
        category: place.category,
      },
      geometry: {
        type: 'Point',
        coordinates: [place.lon, place.lat],
      },
    })),
  };
}

export function buildSelectedPlaceGeoJSON(
  place: PlaceResult | null
): FeatureCollection<Point> {
  if (!place) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          placeId: place.id,
          name: place.name,
          isDroppedPin: Boolean(place.isDroppedPin),
        },
        geometry: {
          type: 'Point',
          coordinates: [place.lon, place.lat],
        },
      },
    ],
  };
}

export function buildUserLocationGeoJSON(
  location: UserLocation | null | undefined
): FeatureCollection<Point> {
  if (!location) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          accuracy: location.accuracyMeters ?? 15,
        },
        geometry: {
          type: 'Point',
          coordinates: [location.lon, location.lat],
        },
      },
    ],
  };
}

/**
 * Generates a small geographic sector polygon ("heading cone") projecting in front
 * of the user's live location dot in the direction of `headingDegrees` (0° = North).
 */
export function buildUserHeadingConeGeoJSON(
  location: UserLocation | null | undefined,
  headingDegrees: number | null | undefined,
  radiusMeters = 45,
  spreadDegrees = 48
): FeatureCollection<Polygon> {
  if (!location || headingDegrees == null || Number.isNaN(headingDegrees)) {
    return { type: 'FeatureCollection', features: [] };
  }

  const latRad = (location.lat * Math.PI) / 180;
  const metersPerDegLat = 111_320;
  const metersPerDegLon = Math.max(111_320 * Math.cos(latRad), 1e-5);

  const halfSpread = spreadDegrees / 2;
  const steps = 8;
  const origin: LngLat = [location.lon, location.lat];
  const ring: LngLat[] = [origin];

  for (let i = 0; i <= steps; i++) {
    const bearingDeg = headingDegrees - halfSpread + (spreadDegrees * i) / steps;
    const bearingRad = (bearingDeg * Math.PI) / 180;
    const dLat = (radiusMeters * Math.cos(bearingRad)) / metersPerDegLat;
    const dLon = (radiusMeters * Math.sin(bearingRad)) / metersPerDegLon;
    ring.push([location.lon + dLon, location.lat + dLat]);
  }
  ring.push(origin);

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { heading: headingDegrees },
        geometry: {
          type: 'Polygon',
          coordinates: [ring],
        },
      },
    ],
  };
}
