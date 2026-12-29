import {
  Camera,
  GeoJSONSource,
  Layer,
  LogManager,
  Map,
  VectorSource,
  type CameraRef,
  type MapRef,
  type PressEvent,
  type PressEventWithFeatures,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import React, {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { StyleSheet, View, type NativeSyntheticEvent } from 'react-native';
import type { FeatureCollection, LineString, Point, Polygon } from 'geojson';

import { PH_CAMERA, TRAFFIC_CONFIG } from '@/constants/config';
import {
  type CameraFollowSnapshot,
  shouldUpdateFollowCamera,
} from '@/services/location/locationStabilizer';
import { BUILDINGS_3D_LAYER_ID, buildProtomapsStyle } from '@/services/map/protomapsStyle';
import { TRAFFIC_SOURCE_ID, createTrafficLayers } from '@/services/map/trafficStyle';
import type { BoundingBox, LngLat, PlaceResult, ResolvedMapTheme } from '@/types/map';

import {
  MAP_OVERLAY_IDS,
  ROUTE_COLORS,
  buildActiveRouteGeoJSON,
  buildAlternativeRoutesGeoJSON,
  buildPlacesGeoJSON,
  buildSelectedPlaceGeoJSON,
  buildUserHeadingConeGeoJSON,
  buildUserLocationGeoJSON,
  normalizePadding,
  type CameraPadding,
  type EaseToOptions,
  type MapCanvasHandle,
  type MapCanvasProps,
} from './MapCanvas.types';

// Offline map assets intentionally subset Noto Sans glyphs to Latin + PH symbols
// (0-1023, 8192-8703) to keep bundle size small. Suppress expected missing-range logs
// and transient offline traffic tile errors when cellular drops mid-drive.
LogManager.onLog(
  (event) =>
    event.message.includes('Failed to load glyph range') ||
    event.message.includes('/v1/flow/')
);

const FOLLOW_EASE_DURATION_MS = 240;

const INITIAL_VIEW_STATE = {
  center: [PH_CAMERA.metroManilaCenter[0], PH_CAMERA.metroManilaCenter[1]] as LngLat,
  zoom: PH_CAMERA.metroManilaZoom,
  pitch: 0,
  bearing: 0,
};

const MAX_BOUNDS: BoundingBox = [
  PH_CAMERA.bounds[0] - 2,
  PH_CAMERA.bounds[1] - 2,
  PH_CAMERA.bounds[2] + 2,
  PH_CAMERA.bounds[3] + 2,
];

const ZERO_PADDING = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
};

const ROUND_LINE_LAYOUT = {
  'line-cap': 'round' as const,
  'line-join': 'round' as const,
};

const ALT_CASING_PAINT_LIGHT = {
  'line-color': ROUTE_COLORS.altCasingLight,
  'line-width': 8,
  'line-opacity': 0.72,
};

const ALT_CASING_PAINT_DARK = {
  'line-color': ROUTE_COLORS.altCasingDark,
  'line-width': 8,
  'line-opacity': 0.72,
};

const ALT_LINE_PAINT_LIGHT = {
  'line-color': ROUTE_COLORS.altLineLight,
  'line-width': 4.5,
  'line-opacity': 0.9,
};

const ALT_LINE_PAINT_DARK = {
  'line-color': ROUTE_COLORS.altLineDark,
  'line-width': 4.5,
  'line-opacity': 0.9,
};

const ACTIVE_ROUTE_CASING_PAINT = {
  'line-color': ROUTE_COLORS.activeCasing,
  'line-width': 9.5,
  'line-opacity': 0.95,
};

const ACTIVE_ROUTE_LINE_PAINT = {
  'line-color': ROUTE_COLORS.activeLine,
  'line-width': 5.5,
  'line-opacity': 1,
};

const SAVED_PLACES_PAINT = {
  'circle-radius': 7,
  'circle-color': '#F59E0B',
  'circle-stroke-color': '#FFFFFF',
  'circle-stroke-width': 2.2,
};

const SEARCH_RESULTS_PAINT = {
  'circle-radius': 7.5,
  'circle-color': '#EF4444',
  'circle-stroke-color': '#FFFFFF',
  'circle-stroke-width': 2.2,
};

const SELECTED_PLACE_HALO_PAINT = {
  'circle-radius': 18,
  'circle-color': '#EF4444',
  'circle-opacity': 0.22,
};

const SELECTED_PLACE_PIN_PAINT = {
  'circle-radius': 9.5,
  'circle-color': '#DC2626',
  'circle-stroke-color': '#FFFFFF',
  'circle-stroke-width': 3,
};

const USER_HEADING_PAINT = {
  'fill-color': '#3B82F6',
  'fill-opacity': 0.24,
};

const USER_LOCATION_ACCURACY_PAINT = {
  'circle-radius': 18,
  'circle-color': '#3B82F6',
  'circle-opacity': 0.2,
};

const USER_LOCATION_DOT_PAINT = {
  'circle-radius': 7.5,
  'circle-color': '#2563EB',
  'circle-stroke-color': '#FFFFFF',
  'circle-stroke-width': 2.8,
};

const TrafficFlowOverlay = memo(function TrafficFlowOverlay({
  tileUrl,
  sessionKey,
  theme,
  beforeId,
}: {
  tileUrl: string;
  sessionKey: number;
  theme: ResolvedMapTheme;
  beforeId?: string;
}) {
  const sourceId = `${TRAFFIC_SOURCE_ID}-${sessionKey}`;
  const trafficLayers = useMemo(
    () => createTrafficLayers(theme, sourceId, String(sessionKey)),
    [theme, sourceId, sessionKey]
  );
  const tiles = useMemo(() => [tileUrl], [tileUrl]);

  return (
    <VectorSource
      key={sourceId}
      id={sourceId}
      tiles={tiles}
      minzoom={TRAFFIC_CONFIG.minZoom}
      maxzoom={TRAFFIC_CONFIG.maxZoom}
    >
      {trafficLayers.map((layer) => (
        <Layer
          key={layer.id}
          id={layer.id}
          type="line"
          source-layer={layer['source-layer']}
          minzoom={layer.minzoom}
          filter={layer.filter}
          layout={layer.layout}
          paint={layer.paint}
          beforeId={beforeId}
        />
      ))}
    </VectorSource>
  );
});

const AltRoutesOverlay = memo(function AltRoutesOverlay({
  data,
  theme,
  onPress,
}: {
  data: FeatureCollection<LineString>;
  theme: ResolvedMapTheme;
  onPress: (event: NativeSyntheticEvent<PressEventWithFeatures>) => void;
}) {
  return (
    <GeoJSONSource id={MAP_OVERLAY_IDS.altRoutesSource} data={data} onPress={onPress}>
      <Layer
        id={MAP_OVERLAY_IDS.altRoutesCasingLayer}
        type="line"
        layout={ROUND_LINE_LAYOUT}
        paint={theme === 'dark' ? ALT_CASING_PAINT_DARK : ALT_CASING_PAINT_LIGHT}
      />
      <Layer
        id={MAP_OVERLAY_IDS.altRoutesLineLayer}
        type="line"
        layout={ROUND_LINE_LAYOUT}
        paint={theme === 'dark' ? ALT_LINE_PAINT_DARK : ALT_LINE_PAINT_LIGHT}
      />
    </GeoJSONSource>
  );
});

const ActiveRouteOverlay = memo(function ActiveRouteOverlay({
  data,
}: {
  data: FeatureCollection<LineString>;
}) {
  return (
    <GeoJSONSource id={MAP_OVERLAY_IDS.activeRouteSource} data={data}>
      <Layer
        id={MAP_OVERLAY_IDS.activeRouteCasingLayer}
        type="line"
        layout={ROUND_LINE_LAYOUT}
        paint={ACTIVE_ROUTE_CASING_PAINT}
      />
      <Layer
        id={MAP_OVERLAY_IDS.activeRouteLineLayer}
        type="line"
        layout={ROUND_LINE_LAYOUT}
        paint={ACTIVE_ROUTE_LINE_PAINT}
      />
    </GeoJSONSource>
  );
});

const SavedPlacesOverlay = memo(function SavedPlacesOverlay({
  data,
  onPress,
}: {
  data: FeatureCollection<Point>;
  onPress: (event: NativeSyntheticEvent<PressEventWithFeatures>) => void;
}) {
  return (
    <GeoJSONSource id={MAP_OVERLAY_IDS.savedPlacesSource} data={data} onPress={onPress}>
      <Layer id={MAP_OVERLAY_IDS.savedPlacesLayer} type="circle" paint={SAVED_PLACES_PAINT} />
    </GeoJSONSource>
  );
});

const SearchResultsOverlay = memo(function SearchResultsOverlay({
  data,
  onPress,
}: {
  data: FeatureCollection<Point>;
  onPress: (event: NativeSyntheticEvent<PressEventWithFeatures>) => void;
}) {
  return (
    <GeoJSONSource id={MAP_OVERLAY_IDS.searchResultsSource} data={data} onPress={onPress}>
      <Layer id={MAP_OVERLAY_IDS.searchResultsLayer} type="circle" paint={SEARCH_RESULTS_PAINT} />
    </GeoJSONSource>
  );
});

const SelectedPlaceOverlay = memo(function SelectedPlaceOverlay({
  data,
}: {
  data: FeatureCollection<Point>;
}) {
  return (
    <GeoJSONSource id={MAP_OVERLAY_IDS.selectedPlaceSource} data={data}>
      <Layer
        id={MAP_OVERLAY_IDS.selectedPlaceHaloLayer}
        type="circle"
        paint={SELECTED_PLACE_HALO_PAINT}
      />
      <Layer
        id={MAP_OVERLAY_IDS.selectedPlacePinLayer}
        type="circle"
        paint={SELECTED_PLACE_PIN_PAINT}
      />
    </GeoJSONSource>
  );
});

const UserHeadingOverlay = memo(function UserHeadingOverlay({
  data,
}: {
  data: FeatureCollection<Polygon>;
}) {
  return (
    <GeoJSONSource id={MAP_OVERLAY_IDS.userHeadingSource} data={data}>
      <Layer id={MAP_OVERLAY_IDS.userHeadingLayer} type="fill" paint={USER_HEADING_PAINT} />
    </GeoJSONSource>
  );
});

const UserLocationOverlay = memo(function UserLocationOverlay({
  data,
}: {
  data: FeatureCollection<Point>;
}) {
  return (
    <GeoJSONSource id={MAP_OVERLAY_IDS.userLocationSource} data={data}>
      <Layer
        id={MAP_OVERLAY_IDS.userLocationAccuracyLayer}
        type="circle"
        paint={USER_LOCATION_ACCURACY_PAINT}
      />
      <Layer
        id={MAP_OVERLAY_IDS.userLocationDotLayer}
        type="circle"
        paint={USER_LOCATION_DOT_PAINT}
      />
    </GeoJSONSource>
  );
});

function clampPitch(pitch?: number): number | undefined {
  if (pitch == null) return undefined;
  return Math.max(0, Math.min(PH_CAMERA.maxPitch, pitch));
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvasNative(
  {
    styleObject,
    theme,
    buildings3D,
    trafficTileUrl,
    trafficSessionKey = 0,
    pmtilesSource,
    assets,
    cameraMode,
    userLocation,
    userHeading,
    routes,
    activeRouteIndex,
    selectedPlace,
    searchResults,
    savedPlaces,
    bottomPadding = 0,
    topPadding = 0,
    onPressMap,
    onLongPressMap,
    onSelectPlace,
    onCameraChange,
    onUserDragStart,
    onSelectRouteIndex,
  },
  ref
) {
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const lastCameraTargetRef = useRef<CameraFollowSnapshot | null>(null);

  const viewStateRef = useRef<{
    center: LngLat;
    zoom: number;
    bearing: number;
    pitch: number;
  }>({
    center: [PH_CAMERA.metroManilaCenter[0], PH_CAMERA.metroManilaCenter[1]],
    zoom: PH_CAMERA.metroManilaZoom,
    bearing: 0,
    pitch: 0,
  });

  const resolvedStyle = useMemo(() => {
    if (styleObject) return styleObject;
    if (!assets) return null;
    return buildProtomapsStyle({
      theme,
      assets,
      pmtilesSource,
      platform: 'native',
      buildings3D,
    });
  }, [styleObject, theme, assets, pmtilesSource, buildings3D]);

  const mapStyleJson = useMemo(
    () => (resolvedStyle ? JSON.stringify(resolvedStyle) : null),
    [resolvedStyle]
  );

  const contentInset = useMemo(
    () => ({
      top: topPadding,
      right: 0,
      bottom: bottomPadding,
      left: 0,
    }),
    [topPadding, bottomPadding]
  );

  const altRoutesGeoJson = useMemo(
    () => buildAlternativeRoutesGeoJSON(routes, activeRouteIndex),
    [routes, activeRouteIndex]
  );

  const activeRouteGeoJson = useMemo(
    () => buildActiveRouteGeoJSON(routes, activeRouteIndex),
    [routes, activeRouteIndex]
  );

  const savedPlacesGeoJson = useMemo(() => buildPlacesGeoJSON(savedPlaces), [savedPlaces]);
  const searchResultsGeoJson = useMemo(() => buildPlacesGeoJSON(searchResults), [searchResults]);
  const selectedPlaceGeoJson = useMemo(
    () => buildSelectedPlaceGeoJSON(selectedPlace),
    [selectedPlace]
  );

  const effectiveHeading = userHeading ?? userLocation?.headingDegrees ?? null;

  const userLocationGeoJson = useMemo(
    () => buildUserLocationGeoJSON(userLocation),
    [userLocation]
  );
  const userHeadingGeoJson = useMemo(
    () => buildUserHeadingConeGeoJSON(userLocation, effectiveHeading),
    [userLocation, effectiveHeading]
  );

  // Lookup maps for O(1) marker tap resolution
  const savedPlaceMap = useMemo(() => {
    const map = new globalThis.Map<string, PlaceResult>();
    for (const p of savedPlaces) map.set(p.id, p);
    return map;
  }, [savedPlaces]);

  const searchResultMap = useMemo(() => {
    const map = new globalThis.Map<string, PlaceResult>();
    for (const p of searchResults) map.set(p.id, p);
    return map;
  }, [searchResults]);

  // Smoothly follow user GPS & sync 2D/3D chase camera with deadband/throttle gating
  useEffect(() => {
    if (!cameraRef.current || !userLocation || cameraMode === 'free') {
      if (cameraMode === 'free') {
        lastCameraTargetRef.current = null;
      }
      return;
    }

    const nowMs = Date.now();
    const targetBearing = cameraMode === 'compass3d' ? effectiveHeading : 0;
    const shouldAnimate = shouldUpdateFollowCamera(lastCameraTargetRef.current, {
      lon: userLocation.lon,
      lat: userLocation.lat,
      bearing: targetBearing,
      mode: cameraMode,
      bottomPadding,
      topPadding,
      nowMs,
    });
    if (!shouldAnimate) {
      return;
    }

    const center: LngLat = [userLocation.lon, userLocation.lat];
    lastCameraTargetRef.current = {
      lon: userLocation.lon,
      lat: userLocation.lat,
      bearing: targetBearing,
      mode: cameraMode,
      bottomPadding,
      topPadding,
      timestamp: nowMs,
    };

    const currentZoom = Number.isFinite(viewStateRef.current.zoom)
      ? viewStateRef.current.zoom
      : PH_CAMERA.metroManilaZoom;
    const currentBearing = Number.isFinite(viewStateRef.current.bearing)
      ? viewStateRef.current.bearing
      : 0;
    const safeBearing =
      effectiveHeading != null && Number.isFinite(effectiveHeading)
        ? effectiveHeading
        : currentBearing;

    if (cameraMode === 'compass3d') {
      // `<Map contentInset>` already reserves `topPadding` & `bottomPadding`,
      // so zero extra padding places the user puck dead-center in the visible map area.
      cameraRef.current.easeTo({
        center,
        zoom: Math.max(currentZoom, PH_CAMERA.navZoom),
        pitch: Math.min(PH_CAMERA.navPitch, PH_CAMERA.maxPitch),
        bearing: safeBearing,
        padding: ZERO_PADDING,
        duration: FOLLOW_EASE_DURATION_MS,
      });
    } else if (cameraMode === 'follow') {
      cameraRef.current.easeTo({
        center,
        zoom: Math.max(currentZoom, 15.5),
        pitch: 0,
        bearing: 0,
        padding: ZERO_PADDING,
        duration: FOLLOW_EASE_DURATION_MS,
      });
    }
  }, [cameraMode, userLocation, effectiveHeading, bottomPadding, topPadding]);

  useImperativeHandle(
    ref,
    () => ({
      flyTo: (center: LngLat, zoom?: number, pitch?: number, bearing?: number) => {
        cameraRef.current?.flyTo({
          center,
          zoom: zoom ?? viewStateRef.current.zoom,
          pitch: clampPitch(pitch),
          bearing,
          duration: 900,
        });
      },
      easeTo: (options: EaseToOptions) => {
        const clampedPitch = clampPitch(options.pitch);
        if (options.center) {
          cameraRef.current?.easeTo({
            center: options.center,
            zoom: options.zoom,
            pitch: clampedPitch,
            bearing: options.bearing,
            padding: options.padding,
            duration: options.duration ?? 450,
          });
        } else {
          void cameraRef.current?.setStop({
            zoom: options.zoom,
            pitch: clampedPitch,
            bearing: options.bearing,
            padding: options.padding,
            duration: options.duration ?? 350,
          });
        }
      },
      fitBounds: (bbox: BoundingBox, padding?: number | CameraPadding) => {
        // `<Map contentInset>` already reserves `topPadding` & `bottomPadding` on native,
        // so pass only modest additive breathing room to avoid exceeding map height.
        cameraRef.current?.fitBounds(bbox, {
          padding: normalizePadding(padding, 48, 56),
          duration: 750,
        });
      },
      resetNorth: () => {
        void cameraRef.current?.setStop({
          bearing: 0,
          pitch: 0,
          duration: 350,
        });
      },
      zoomIn: () => {
        cameraRef.current?.zoomTo(Math.min(viewStateRef.current.zoom + 1, 19), {
          duration: 220,
        });
      },
      zoomOut: () => {
        cameraRef.current?.zoomTo(Math.max(viewStateRef.current.zoom - 1, 4), {
          duration: 220,
        });
      },
    }),
    []
  );

  const handleRegionWillChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      if (event.nativeEvent.userInteraction) {
        onUserDragStart?.();
      }
    },
    [onUserDragStart]
  );

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      const { center, zoom, bearing, pitch, bounds } = event.nativeEvent;
      if (
        !Number.isFinite(zoom) ||
        !Number.isFinite(bearing) ||
        !Array.isArray(center) ||
        center.length < 2 ||
        !Number.isFinite(center[0]) ||
        !Number.isFinite(center[1])
      ) {
        return;
      }
      const safePitch = Number.isFinite(pitch) ? pitch : viewStateRef.current.pitch;
      viewStateRef.current = { center, zoom, bearing, pitch: safePitch };
      onCameraChange?.({
        center,
        zoom,
        bearing,
        pitch: safePitch,
        bounds,
      });
    },
    [onCameraChange]
  );

  const handleMapPress = useCallback(
    (event: NativeSyntheticEvent<PressEvent | PressEventWithFeatures>) => {
      onPressMap?.(event.nativeEvent.lngLat);
    },
    [onPressMap]
  );

  const handleMapLongPress = useCallback(
    (event: NativeSyntheticEvent<PressEvent>) => {
      onLongPressMap?.(event.nativeEvent.lngLat);
    },
    [onLongPressMap]
  );

  const handleAltRoutePress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
      const feature = event.nativeEvent.features?.[0];
      const routeIndex = feature?.properties?.routeIndex;
      if (typeof routeIndex === 'number') {
        event.stopPropagation();
        onSelectRouteIndex?.(routeIndex);
      }
    },
    [onSelectRouteIndex]
  );

  const handleSavedPlacePress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
      const placeId = event.nativeEvent.features?.[0]?.properties?.placeId;
      if (typeof placeId === 'string') {
        const match = savedPlaceMap.get(placeId);
        if (match) {
          event.stopPropagation();
          onSelectPlace?.(match);
        }
      }
    },
    [savedPlaceMap, onSelectPlace]
  );

  const handleSearchResultPress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
      const placeId = event.nativeEvent.features?.[0]?.properties?.placeId;
      if (typeof placeId === 'string') {
        const match = searchResultMap.get(placeId);
        if (match) {
          event.stopPropagation();
          onSelectPlace?.(match);
        }
      }
    },
    [searchResultMap, onSelectPlace]
  );

  if (!mapStyleJson) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: theme === 'dark' ? '#1f1f1f' : '#80deea' },
        ]}
      />
    );
  }

  return (
    <View style={styles.container}>
      <Map
        ref={mapRef}
        style={styles.map}
        mapStyle={mapStyleJson}
        logo={false}
        compass={false}
        attribution={false}
        scaleBar={false}
        touchPitch
        touchRotate
        contentInset={contentInset}
        onPress={handleMapPress}
        onLongPress={handleMapLongPress}
        onRegionWillChange={handleRegionWillChange}
        onRegionDidChange={handleRegionDidChange}
      >
        <Camera
          ref={cameraRef}
          initialViewState={INITIAL_VIEW_STATE}
          minZoom={4}
          maxZoom={19}
          maxBounds={MAX_BOUNDS}
        />

        {/* Live traffic road congestion overlay (below 3D buildings, labels, and route polylines) */}
        {trafficTileUrl ? (
          <TrafficFlowOverlay
            tileUrl={trafficTileUrl}
            sessionKey={trafficSessionKey}
            theme={theme}
            beforeId={pmtilesSource ? BUILDINGS_3D_LAYER_ID : undefined}
          />
        ) : null}

        {/* Alternative routes (tappable to switch active route) */}
        <AltRoutesOverlay
          data={altRoutesGeoJson}
          theme={theme}
          onPress={handleAltRoutePress}
        />

        {/* Active route (Google-Maps-style dark blue casing + bright blue inner line) */}
        <ActiveRouteOverlay data={activeRouteGeoJson} />

        {/* Saved places markers */}
        <SavedPlacesOverlay data={savedPlacesGeoJson} onPress={handleSavedPlacePress} />

        {/* Search result markers */}
        <SearchResultsOverlay data={searchResultsGeoJson} onPress={handleSearchResultPress} />

        {/* Selected place / dropped pin */}
        <SelectedPlaceOverlay data={selectedPlaceGeoJson} />

        {/* Live user heading cone */}
        <UserHeadingOverlay data={userHeadingGeoJson} />

        {/* Live user GPS puck */}
        <UserLocationOverlay data={userLocationGeoJson} />
      </Map>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
});
