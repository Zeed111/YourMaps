import {
  AttributionControl,
  Map as MapLibreMap,
  addProtocol,
  setWorkerUrl,
  type GeoJSONSource as MapLibreGeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import { FileSource, PMTiles, Protocol } from 'pmtiles';
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { StyleSheet, View } from 'react-native';

import { PH_CAMERA, TRAFFIC_CONFIG } from '@/constants/config';
import {
  type CameraFollowSnapshot,
  shouldUpdateFollowCamera,
} from '@/services/location/locationStabilizer';
import { BUILDINGS_3D_LAYER_ID, buildProtomapsStyle } from '@/services/map/protomapsStyle';
import {
  TRAFFIC_LAYER_IDS,
  TRAFFIC_SOURCE_ID,
  createTrafficLayers,
} from '@/services/map/trafficStyle';
import type { BoundingBox, LngLat, PlaceResult } from '@/types/map';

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

// Inject MapLibre GL JS CSS and configure the static Web Worker URL once in browser environments.
// (Metro Web does not rewrite `new URL('./maplibre-gl-worker.mjs', import.meta.url)` inside node_modules.)
if (typeof window !== 'undefined') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('maplibre-gl/dist/maplibre-gl.css');
  setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.js`);
}

// Register the global `pmtiles://` protocol once per browser session.
let globalPmtilesProtocol: Protocol | null = null;

function ensurePmtilesProtocol(): Protocol {
  if (!globalPmtilesProtocol) {
    globalPmtilesProtocol = new Protocol();
    addProtocol('pmtiles', globalPmtilesProtocol.tile);
  }
  return globalPmtilesProtocol;
}

function clampPitch(pitch?: number): number | undefined {
  if (pitch == null) return undefined;
  return Math.max(0, Math.min(PH_CAMERA.maxPitch, pitch));
}

interface OverlaysSnapshot {
  theme: MapCanvasProps['theme'];
  buildings3D: boolean;
  trafficTileUrl: string | null;
  altRoutes: ReturnType<typeof buildAlternativeRoutesGeoJSON>;
  activeRoute: ReturnType<typeof buildActiveRouteGeoJSON>;
  savedPlaces: ReturnType<typeof buildPlacesGeoJSON>;
  searchResults: ReturnType<typeof buildPlacesGeoJSON>;
  selectedPlace: ReturnType<typeof buildSelectedPlaceGeoJSON>;
  userLocation: ReturnType<typeof buildUserLocationGeoJSON>;
  userHeading: ReturnType<typeof buildUserHeadingConeGeoJSON>;
}

const TRAFFIC_LAYER_REMOVAL_ORDER = [
  TRAFFIC_LAYER_IDS.closure,
  TRAFFIC_LAYER_IDS.flow,
  TRAFFIC_LAYER_IDS.casing,
] as const;

function syncTrafficOverlay(
  map: MapLibreMap,
  trafficTileUrl: string | null,
  theme: MapCanvasProps['theme'],
  lastTileUrlRef?: { current: string | null }
): void {
  if (!trafficTileUrl) {
    for (const layerId of TRAFFIC_LAYER_REMOVAL_ORDER) {
      if (map.getLayer(layerId)) {
        map.removeLayer(layerId);
      }
    }
    if (map.getSource(TRAFFIC_SOURCE_ID)) {
      map.removeSource(TRAFFIC_SOURCE_ID);
    }
    if (lastTileUrlRef) {
      lastTileUrlRef.current = null;
    }
    return;
  }

  const existingSource = map.getSource(TRAFFIC_SOURCE_ID) as
    | { setTiles?: (tiles: string[]) => void }
    | undefined;

  if (!existingSource) {
    map.addSource(TRAFFIC_SOURCE_ID, {
      type: 'vector',
      tiles: [trafficTileUrl],
      minzoom: TRAFFIC_CONFIG.minZoom,
      maxzoom: TRAFFIC_CONFIG.maxZoom,
    });
  } else if (lastTileUrlRef && lastTileUrlRef.current !== trafficTileUrl) {
    existingSource.setTiles?.([trafficTileUrl]);
  }

  if (lastTileUrlRef) {
    lastTileUrlRef.current = trafficTileUrl;
  }

  const anchorId = map.getLayer(BUILDINGS_3D_LAYER_ID) ? BUILDINGS_3D_LAYER_ID : undefined;
  const trafficLayers = createTrafficLayers(theme, TRAFFIC_SOURCE_ID);

  for (const layer of trafficLayers) {
    if (!map.getLayer(layer.id)) {
      map.addLayer(layer, anchorId);
    } else if (layer.paint) {
      type LinePaintKey = keyof NonNullable<typeof layer.paint>;
      for (const [prop, val] of Object.entries(layer.paint)) {
        map.setPaintProperty(layer.id, prop as LinePaintKey, val);
      }
    }
  }
}

function attachOverlayLayers(
  map: MapLibreMap,
  data: OverlaysSnapshot,
  lastTrafficUrlRef?: { current: string | null }
): void {
  syncTrafficOverlay(map, data.trafficTileUrl, data.theme, lastTrafficUrlRef);

  const altCasingColor =
    data.theme === 'dark' ? ROUTE_COLORS.altCasingDark : ROUTE_COLORS.altCasingLight;
  const altLineColor =
    data.theme === 'dark' ? ROUTE_COLORS.altLineDark : ROUTE_COLORS.altLineLight;

  const ensureSource = (id: string, geojson: GeoJSON.FeatureCollection) => {
    const existing = map.getSource(id) as MapLibreGeoJSONSource | undefined;
    if (existing) {
      existing.setData(geojson);
    } else {
      map.addSource(id, { type: 'geojson', data: geojson });
    }
  };

  ensureSource(MAP_OVERLAY_IDS.altRoutesSource, data.altRoutes);
  if (!map.getLayer(MAP_OVERLAY_IDS.altRoutesCasingLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.altRoutesCasingLayer,
      type: 'line',
      source: MAP_OVERLAY_IDS.altRoutesSource,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': altCasingColor, 'line-width': 8, 'line-opacity': 0.72 },
    });
  }
  if (!map.getLayer(MAP_OVERLAY_IDS.altRoutesLineLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.altRoutesLineLayer,
      type: 'line',
      source: MAP_OVERLAY_IDS.altRoutesSource,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': altLineColor, 'line-width': 4.5, 'line-opacity': 0.9 },
    });
  }

  ensureSource(MAP_OVERLAY_IDS.activeRouteSource, data.activeRoute);
  if (!map.getLayer(MAP_OVERLAY_IDS.activeRouteCasingLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.activeRouteCasingLayer,
      type: 'line',
      source: MAP_OVERLAY_IDS.activeRouteSource,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ROUTE_COLORS.activeCasing,
        'line-width': 9.5,
        'line-opacity': 0.95,
      },
    });
  }
  if (!map.getLayer(MAP_OVERLAY_IDS.activeRouteLineLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.activeRouteLineLayer,
      type: 'line',
      source: MAP_OVERLAY_IDS.activeRouteSource,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ROUTE_COLORS.activeLine,
        'line-width': 5.5,
        'line-opacity': 1,
      },
    });
  }

  ensureSource(MAP_OVERLAY_IDS.savedPlacesSource, data.savedPlaces);
  if (!map.getLayer(MAP_OVERLAY_IDS.savedPlacesLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.savedPlacesLayer,
      type: 'circle',
      source: MAP_OVERLAY_IDS.savedPlacesSource,
      paint: {
        'circle-radius': 7,
        'circle-color': '#F59E0B',
        'circle-stroke-color': '#FFFFFF',
        'circle-stroke-width': 2.2,
      },
    });
  }

  ensureSource(MAP_OVERLAY_IDS.searchResultsSource, data.searchResults);
  if (!map.getLayer(MAP_OVERLAY_IDS.searchResultsLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.searchResultsLayer,
      type: 'circle',
      source: MAP_OVERLAY_IDS.searchResultsSource,
      paint: {
        'circle-radius': 7.5,
        'circle-color': '#EF4444',
        'circle-stroke-color': '#FFFFFF',
        'circle-stroke-width': 2.2,
      },
    });
  }

  ensureSource(MAP_OVERLAY_IDS.selectedPlaceSource, data.selectedPlace);
  if (!map.getLayer(MAP_OVERLAY_IDS.selectedPlaceHaloLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.selectedPlaceHaloLayer,
      type: 'circle',
      source: MAP_OVERLAY_IDS.selectedPlaceSource,
      paint: { 'circle-radius': 18, 'circle-color': '#EF4444', 'circle-opacity': 0.22 },
    });
  }
  if (!map.getLayer(MAP_OVERLAY_IDS.selectedPlacePinLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.selectedPlacePinLayer,
      type: 'circle',
      source: MAP_OVERLAY_IDS.selectedPlaceSource,
      paint: {
        'circle-radius': 9.5,
        'circle-color': '#DC2626',
        'circle-stroke-color': '#FFFFFF',
        'circle-stroke-width': 3,
      },
    });
  }

  ensureSource(MAP_OVERLAY_IDS.userHeadingSource, data.userHeading);
  if (!map.getLayer(MAP_OVERLAY_IDS.userHeadingLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.userHeadingLayer,
      type: 'fill',
      source: MAP_OVERLAY_IDS.userHeadingSource,
      paint: { 'fill-color': '#3B82F6', 'fill-opacity': 0.24 },
    });
  }

  ensureSource(MAP_OVERLAY_IDS.userLocationSource, data.userLocation);
  if (!map.getLayer(MAP_OVERLAY_IDS.userLocationAccuracyLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.userLocationAccuracyLayer,
      type: 'circle',
      source: MAP_OVERLAY_IDS.userLocationSource,
      paint: { 'circle-radius': 18, 'circle-color': '#3B82F6', 'circle-opacity': 0.2 },
    });
  }
  if (!map.getLayer(MAP_OVERLAY_IDS.userLocationDotLayer)) {
    map.addLayer({
      id: MAP_OVERLAY_IDS.userLocationDotLayer,
      type: 'circle',
      source: MAP_OVERLAY_IDS.userLocationSource,
      paint: {
        'circle-radius': 7.5,
        'circle-color': '#2563EB',
        'circle-stroke-color': '#FFFFFF',
        'circle-stroke-width': 2.8,
      },
    });
  }

  if (map.getLayer(BUILDINGS_3D_LAYER_ID)) {
    map.setLayoutProperty(
      BUILDINGS_3D_LAYER_ID,
      'visibility',
      data.buildings3D ? 'visible' : 'none'
    );
  }
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvasWeb(
  {
    styleObject,
    theme,
    buildings3D,
    trafficTileUrl,
    pmtilesSource,
    localPmtilesFile,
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleLoadedRef = useRef(false);
  const lastCameraTargetRef = useRef<CameraFollowSnapshot | null>(null);
  const lastTrafficUrlRef = useRef<string | null>(null);

  // Keep latest callbacks & lookup data in refs so map event listeners never go stale.
  const callbacksRef = useRef({
    onPressMap,
    onLongPressMap,
    onSelectPlace,
    onCameraChange,
    onUserDragStart,
    onSelectRouteIndex,
  });
  callbacksRef.current = {
    onPressMap,
    onLongPressMap,
    onSelectPlace,
    onCameraChange,
    onUserDragStart,
    onSelectRouteIndex,
  };

  const placesLookupRef = useRef<{
    saved: globalThis.Map<string, PlaceResult>;
    search: globalThis.Map<string, PlaceResult>;
  }>({
    saved: new globalThis.Map(),
    search: new globalThis.Map(),
  });

  useEffect(() => {
    const saved = new globalThis.Map<string, PlaceResult>();
    for (const p of savedPlaces) saved.set(p.id, p);
    const search = new globalThis.Map<string, PlaceResult>();
    for (const p of searchResults) search.set(p.id, p);
    placesLookupRef.current = { saved, search };
  }, [savedPlaces, searchResults]);

  // Register local picked `.pmtiles` File with the global pmtiles Protocol when provided.
  const effectivePmtilesSource = useMemo(() => {
    if (localPmtilesFile) {
      const protocol = ensurePmtilesProtocol();
      const fileSource = new FileSource(localPmtilesFile);
      const archive = new PMTiles(fileSource);
      protocol.add(archive);
      return `pmtiles://${fileSource.getKey()}`;
    }
    return pmtilesSource ?? null;
  }, [localPmtilesFile, pmtilesSource]);

  const webOrigin = typeof window !== 'undefined' ? window.location.origin : undefined;

  // Build base style (note: `buildings3D` visibility is updated imperatively without reloading style).
  const initialBuildings3DRef = useRef(buildings3D);
  const baseStyle = useMemo(() => {
    if (styleObject) return styleObject;
    if (!assets) return null;
    return buildProtomapsStyle({
      theme,
      assets,
      pmtilesSource: effectivePmtilesSource,
      platform: 'web',
      buildings3D: initialBuildings3DRef.current,
      webOrigin,
    });
  }, [styleObject, theme, assets, effectivePmtilesSource, webOrigin]);

  const effectiveHeading = userHeading ?? userLocation?.headingDegrees ?? null;

  const overlaysDataRef = useRef<OverlaysSnapshot>({
    theme,
    buildings3D,
    trafficTileUrl: trafficTileUrl ?? null,
    altRoutes: buildAlternativeRoutesGeoJSON(routes, activeRouteIndex),
    activeRoute: buildActiveRouteGeoJSON(routes, activeRouteIndex),
    savedPlaces: buildPlacesGeoJSON(savedPlaces),
    searchResults: buildPlacesGeoJSON(searchResults),
    selectedPlace: buildSelectedPlaceGeoJSON(selectedPlace),
    userLocation: buildUserLocationGeoJSON(userLocation),
    userHeading: buildUserHeadingConeGeoJSON(userLocation, effectiveHeading),
  });

  overlaysDataRef.current = {
    theme,
    buildings3D,
    trafficTileUrl: trafficTileUrl ?? null,
    altRoutes: buildAlternativeRoutesGeoJSON(routes, activeRouteIndex),
    activeRoute: buildActiveRouteGeoJSON(routes, activeRouteIndex),
    savedPlaces: buildPlacesGeoJSON(savedPlaces),
    searchResults: buildPlacesGeoJSON(searchResults),
    selectedPlace: buildSelectedPlaceGeoJSON(selectedPlace),
    userLocation: buildUserLocationGeoJSON(userLocation),
    userHeading: buildUserHeadingConeGeoJSON(userLocation, effectiveHeading),
  };

  const hasBaseStyle = Boolean(baseStyle);
  const latestBaseStyleRef = useRef(baseStyle);
  latestBaseStyleRef.current = baseStyle;

  // Initialize MapLibre GL JS instance once container and initial style are ready.
  useEffect(() => {
    const container = containerRef.current;
    const initialStyle = latestBaseStyleRef.current;
    if (!container || !hasBaseStyle || !initialStyle || mapRef.current) {
      return;
    }

    ensurePmtilesProtocol();

    const map = new MapLibreMap({
      container,
      style: initialStyle,
      center: [PH_CAMERA.metroManilaCenter[0], PH_CAMERA.metroManilaCenter[1]],
      zoom: PH_CAMERA.metroManilaZoom,
      minZoom: 4,
      maxZoom: 19,
      maxPitch: PH_CAMERA.maxPitch,
      attributionControl: false,
    });

    map.addControl(new AttributionControl({ compact: true }), 'bottom-right');
    mapRef.current = map;

    map.on('style.load', () => {
      styleLoadedRef.current = true;
      lastTrafficUrlRef.current = null;
      attachOverlayLayers(map, overlaysDataRef.current, lastTrafficUrlRef);
    });

    const handleUserGestureStart = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) {
        callbacksRef.current.onUserDragStart?.();
      }
    };
    map.on('dragstart', handleUserGestureStart);
    map.on('rotatestart', handleUserGestureStart);
    map.on('pitchstart', handleUserGestureStart);

    map.on('moveend', () => {
      const center = map.getCenter();
      const b = map.getBounds();
      callbacksRef.current.onCameraChange?.({
        center: [center.lng, center.lat],
        zoom: map.getZoom(),
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        bounds: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
      });
    });

    const interactiveLayers = [
      MAP_OVERLAY_IDS.searchResultsLayer,
      MAP_OVERLAY_IDS.savedPlacesLayer,
      MAP_OVERLAY_IDS.altRoutesLineLayer,
      MAP_OVERLAY_IDS.altRoutesCasingLayer,
    ];

    map.on('mousemove', (e: MapMouseEvent) => {
      if (!styleLoadedRef.current) return;
      const presentLayers = interactiveLayers.filter((id) => Boolean(map.getLayer(id)));
      if (presentLayers.length === 0) return;
      const hit = map.queryRenderedFeatures(e.point, { layers: presentLayers });
      map.getCanvas().style.cursor = hit.length > 0 ? 'pointer' : '';
    });

    map.on('click', (e: MapMouseEvent) => {
      if (styleLoadedRef.current) {
        const searchLayers = [MAP_OVERLAY_IDS.searchResultsLayer].filter((id) =>
          Boolean(map.getLayer(id))
        );
        if (searchLayers.length > 0) {
          const hits = map.queryRenderedFeatures(e.point, { layers: searchLayers });
          const placeId = hits[0]?.properties?.placeId;
          if (typeof placeId === 'string') {
            const found = placesLookupRef.current.search.get(placeId);
            if (found) {
              callbacksRef.current.onSelectPlace?.(found);
              return;
            }
          }
        }

        const savedLayers = [MAP_OVERLAY_IDS.savedPlacesLayer].filter((id) =>
          Boolean(map.getLayer(id))
        );
        if (savedLayers.length > 0) {
          const hits = map.queryRenderedFeatures(e.point, { layers: savedLayers });
          const placeId = hits[0]?.properties?.placeId;
          if (typeof placeId === 'string') {
            const found = placesLookupRef.current.saved.get(placeId);
            if (found) {
              callbacksRef.current.onSelectPlace?.(found);
              return;
            }
          }
        }

        const altLayers = [
          MAP_OVERLAY_IDS.altRoutesLineLayer,
          MAP_OVERLAY_IDS.altRoutesCasingLayer,
        ].filter((id) => Boolean(map.getLayer(id)));
        if (altLayers.length > 0) {
          const hits = map.queryRenderedFeatures(e.point, { layers: altLayers });
          const idx = hits[0]?.properties?.routeIndex;
          if (typeof idx === 'number') {
            callbacksRef.current.onSelectRouteIndex?.(idx);
            return;
          }
        }
      }

      callbacksRef.current.onPressMap?.([e.lngLat.lng, e.lngLat.lat]);
    });

    // Right-click drops a pin on desktop browsers.
    map.on('contextmenu', (e: MapMouseEvent) => {
      e.preventDefault();
      callbacksRef.current.onLongPressMap?.([e.lngLat.lng, e.lngLat.lat]);
    });

    // Long-press pointer detection (550ms) for touchscreens & trackpads on Web.
    let longPressTimer: ReturnType<typeof setTimeout> | null = null;
    let startPoint: { x: number; y: number } | null = null;

    const clearLongPress = () => {
      if (longPressTimer) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
      startPoint = null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      if (ev.button !== 0) return;
      startPoint = { x: ev.clientX, y: ev.clientY };
      const rect = container.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      longPressTimer = setTimeout(() => {
        const lngLat = map.unproject([px, py]);
        callbacksRef.current.onLongPressMap?.([lngLat.lng, lngLat.lat]);
        clearLongPress();
      }, 550);
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (!startPoint) return;
      const dx = ev.clientX - startPoint.x;
      const dy = ev.clientY - startPoint.y;
      if (dx * dx + dy * dy > 64) {
        clearLongPress();
      }
    };

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerup', clearLongPress);
    container.addEventListener('pointercancel', clearLongPress);

    return () => {
      clearLongPress();
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerup', clearLongPress);
      container.removeEventListener('pointercancel', clearLongPress);
      styleLoadedRef.current = false;
      map.remove();
      mapRef.current = null;
    };
  }, [hasBaseStyle]);

  // Apply base style changes (theme switch or `.pmtiles` source change).
  const prevStyleRef = useRef(baseStyle);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !baseStyle || prevStyleRef.current === baseStyle) {
      prevStyleRef.current = baseStyle;
      return;
    }
    prevStyleRef.current = baseStyle;
    styleLoadedRef.current = false;
    map.setStyle(baseStyle);
  }, [baseStyle]);

  // Toggle 3D buildings layer imperatively with zero style reload flash.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    if (map.getLayer(BUILDINGS_3D_LAYER_ID)) {
      map.setLayoutProperty(
        BUILDINGS_3D_LAYER_ID,
        'visibility',
        buildings3D ? 'visible' : 'none'
      );
    }
  }, [buildings3D]);

  // Toggle or update live traffic vector tiles imperatively with zero style reload flash.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    syncTrafficOverlay(map, trafficTileUrl ?? null, theme, lastTrafficUrlRef);
  }, [trafficTileUrl, theme]);

  // Update GeoJSON overlay sources smoothly whenever data changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;
    const data = overlaysDataRef.current;

    const updateSource = (id: string, geojson: GeoJSON.FeatureCollection) => {
      const src = map.getSource(id) as MapLibreGeoJSONSource | undefined;
      src?.setData(geojson);
    };

    updateSource(MAP_OVERLAY_IDS.altRoutesSource, data.altRoutes);
    updateSource(MAP_OVERLAY_IDS.activeRouteSource, data.activeRoute);
    updateSource(MAP_OVERLAY_IDS.savedPlacesSource, data.savedPlaces);
    updateSource(MAP_OVERLAY_IDS.searchResultsSource, data.searchResults);
    updateSource(MAP_OVERLAY_IDS.selectedPlaceSource, data.selectedPlace);
    updateSource(MAP_OVERLAY_IDS.userLocationSource, data.userLocation);
    updateSource(MAP_OVERLAY_IDS.userHeadingSource, data.userHeading);
  }, [
    routes,
    activeRouteIndex,
    savedPlaces,
    searchResults,
    selectedPlace,
    userLocation,
    effectiveHeading,
  ]);

  // Sync camera follow / 3D compass modes on Web with deadband/throttle gating.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !userLocation || cameraMode === 'free') {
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

    if (cameraMode === 'compass3d') {
      map.easeTo({
        center,
        zoom: Math.max(map.getZoom(), PH_CAMERA.navZoom),
        pitch: Math.min(PH_CAMERA.navPitch, PH_CAMERA.maxPitch),
        bearing: effectiveHeading ?? map.getBearing(),
        padding: {
          top: topPadding,
          right: 0,
          bottom: bottomPadding,
          left: 0,
        },
        duration: 320,
      });
    } else if (cameraMode === 'follow') {
      map.easeTo({
        center,
        zoom: Math.max(map.getZoom(), 15.5),
        pitch: 0,
        bearing: 0,
        padding: {
          top: topPadding,
          right: 0,
          bottom: bottomPadding,
          left: 0,
        },
        duration: 320,
      });
    }
  }, [cameraMode, userLocation, effectiveHeading, bottomPadding, topPadding]);

  useImperativeHandle(
    ref,
    () => ({
      flyTo: (center: LngLat, zoom?: number, pitch?: number, bearing?: number) => {
        mapRef.current?.flyTo({
          center,
          zoom: zoom ?? mapRef.current.getZoom(),
          pitch: clampPitch(pitch),
          bearing,
          duration: 900,
        });
      },
      easeTo: (options: EaseToOptions) => {
        mapRef.current?.easeTo({
          center: options.center,
          zoom: options.zoom,
          pitch: clampPitch(options.pitch),
          bearing: options.bearing,
          padding: options.padding
            ? normalizePadding(options.padding, bottomPadding, topPadding)
            : undefined,
          duration: options.duration ?? 450,
        });
      },
      fitBounds: (bbox: BoundingBox, padding?: number | CameraPadding) => {
        const extra = normalizePadding(padding, 48, 56);
        mapRef.current?.fitBounds(
          [
            [bbox[0], bbox[1]],
            [bbox[2], bbox[3]],
          ],
          {
            padding: {
              top: extra.top + topPadding,
              right: extra.right,
              bottom: extra.bottom + bottomPadding,
              left: extra.left,
            },
            duration: 750,
          }
        );
      },
      resetNorth: () => {
        mapRef.current?.easeTo({
          bearing: 0,
          pitch: 0,
          duration: 350,
        });
      },
      zoomIn: () => {
        mapRef.current?.zoomIn({ duration: 220 });
      },
      zoomOut: () => {
        mapRef.current?.zoomOut({ duration: 220 });
      },
    }),
    [bottomPadding, topPadding]
  );

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme === 'dark' ? '#1f1f1f' : '#80deea' },
      ]}
    >
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
        }}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
