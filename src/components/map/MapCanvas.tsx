import {
  Camera,
  GeoJSONSource,
  Layer,
  Map,
  type CameraRef,
  type MapRef,
  type PressEvent,
  type PressEventWithFeatures,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { StyleSheet, View, type NativeSyntheticEvent } from 'react-native';

import { PH_CAMERA } from '@/constants/config';
import { buildProtomapsStyle } from '@/services/map/protomapsStyle';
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

function clampPitch(pitch?: number): number | undefined {
  if (pitch == null) return undefined;
  return Math.max(0, Math.min(PH_CAMERA.maxPitch, pitch));
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvasNative(
  {
    styleObject,
    theme,
    buildings3D,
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

  // Smoothly follow user GPS & sync 2D/3D chase camera when cameraMode is active
  useEffect(() => {
    if (!cameraRef.current || !userLocation || cameraMode === 'free') {
      return;
    }

    const center: LngLat = [userLocation.lon, userLocation.lat];

    if (cameraMode === 'compass3d') {
      cameraRef.current.easeTo({
        center,
        zoom: Math.max(viewStateRef.current.zoom, PH_CAMERA.navZoom),
        pitch: Math.min(PH_CAMERA.navPitch, PH_CAMERA.maxPitch),
        bearing: effectiveHeading ?? viewStateRef.current.bearing,
        padding: {
          top: topPadding + 48,
          right: 24,
          bottom: bottomPadding + 140,
          left: 24,
        },
        duration: 500,
      });
    } else if (cameraMode === 'follow') {
      cameraRef.current.easeTo({
        center,
        zoom: Math.max(viewStateRef.current.zoom, 15.5),
        pitch: 0,
        bearing: 0,
        padding: {
          top: topPadding + 24,
          right: 24,
          bottom: bottomPadding + 24,
          left: 24,
        },
        duration: 450,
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
        cameraRef.current?.fitBounds(bbox, {
          padding: normalizePadding(padding, bottomPadding + 48, topPadding + 64),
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
    [bottomPadding, topPadding]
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
      viewStateRef.current = { center, zoom, bearing, pitch };
      onCameraChange?.({
        center,
        zoom,
        bearing,
        pitch,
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

  if (!resolvedStyle) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: theme === 'dark' ? '#1f1f1f' : '#80deea' },
        ]}
      />
    );
  }

  const altCasingColor =
    theme === 'dark' ? ROUTE_COLORS.altCasingDark : ROUTE_COLORS.altCasingLight;
  const altLineColor =
    theme === 'dark' ? ROUTE_COLORS.altLineDark : ROUTE_COLORS.altLineLight;

  return (
    <View style={styles.container}>
      <Map
        ref={mapRef}
        style={styles.map}
        mapStyle={resolvedStyle}
        logo={false}
        compass={false}
        attribution={false}
        scaleBar={false}
        touchPitch
        touchRotate
        contentInset={{
          top: topPadding,
          right: 0,
          bottom: bottomPadding,
          left: 0,
        }}
        onPress={handleMapPress}
        onLongPress={handleMapLongPress}
        onRegionWillChange={handleRegionWillChange}
        onRegionDidChange={handleRegionDidChange}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: [PH_CAMERA.metroManilaCenter[0], PH_CAMERA.metroManilaCenter[1]],
            zoom: PH_CAMERA.metroManilaZoom,
            pitch: 0,
            bearing: 0,
          }}
          minZoom={4}
          maxZoom={19}
          maxBounds={[
            PH_CAMERA.bounds[0] - 2,
            PH_CAMERA.bounds[1] - 2,
            PH_CAMERA.bounds[2] + 2,
            PH_CAMERA.bounds[3] + 2,
          ]}
        />

        {/* Alternative routes (tappable to switch active route) */}
        <GeoJSONSource
          id={MAP_OVERLAY_IDS.altRoutesSource}
          data={altRoutesGeoJson}
          onPress={handleAltRoutePress}
        >
          <Layer
            id={MAP_OVERLAY_IDS.altRoutesCasingLayer}
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': altCasingColor,
              'line-width': 8,
              'line-opacity': 0.72,
            }}
          />
          <Layer
            id={MAP_OVERLAY_IDS.altRoutesLineLayer}
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': altLineColor,
              'line-width': 4.5,
              'line-opacity': 0.9,
            }}
          />
        </GeoJSONSource>

        {/* Active route (Google-Maps-style dark blue casing + bright blue inner line) */}
        <GeoJSONSource id={MAP_OVERLAY_IDS.activeRouteSource} data={activeRouteGeoJson}>
          <Layer
            id={MAP_OVERLAY_IDS.activeRouteCasingLayer}
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': ROUTE_COLORS.activeCasing,
              'line-width': 9.5,
              'line-opacity': 0.95,
            }}
          />
          <Layer
            id={MAP_OVERLAY_IDS.activeRouteLineLayer}
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': ROUTE_COLORS.activeLine,
              'line-width': 5.5,
              'line-opacity': 1,
            }}
          />
        </GeoJSONSource>

        {/* Saved places markers */}
        <GeoJSONSource
          id={MAP_OVERLAY_IDS.savedPlacesSource}
          data={savedPlacesGeoJson}
          onPress={handleSavedPlacePress}
        >
          <Layer
            id={MAP_OVERLAY_IDS.savedPlacesLayer}
            type="circle"
            paint={{
              'circle-radius': 7,
              'circle-color': '#F59E0B',
              'circle-stroke-color': '#FFFFFF',
              'circle-stroke-width': 2.2,
            }}
          />
        </GeoJSONSource>

        {/* Search result markers */}
        <GeoJSONSource
          id={MAP_OVERLAY_IDS.searchResultsSource}
          data={searchResultsGeoJson}
          onPress={handleSearchResultPress}
        >
          <Layer
            id={MAP_OVERLAY_IDS.searchResultsLayer}
            type="circle"
            paint={{
              'circle-radius': 7.5,
              'circle-color': '#EF4444',
              'circle-stroke-color': '#FFFFFF',
              'circle-stroke-width': 2.2,
            }}
          />
        </GeoJSONSource>

        {/* Selected place / dropped pin */}
        <GeoJSONSource id={MAP_OVERLAY_IDS.selectedPlaceSource} data={selectedPlaceGeoJson}>
          <Layer
            id={MAP_OVERLAY_IDS.selectedPlaceHaloLayer}
            type="circle"
            paint={{
              'circle-radius': 18,
              'circle-color': '#EF4444',
              'circle-opacity': 0.22,
            }}
          />
          <Layer
            id={MAP_OVERLAY_IDS.selectedPlacePinLayer}
            type="circle"
            paint={{
              'circle-radius': 9.5,
              'circle-color': '#DC2626',
              'circle-stroke-color': '#FFFFFF',
              'circle-stroke-width': 3,
            }}
          />
        </GeoJSONSource>

        {/* Live user heading cone */}
        <GeoJSONSource id={MAP_OVERLAY_IDS.userHeadingSource} data={userHeadingGeoJson}>
          <Layer
            id={MAP_OVERLAY_IDS.userHeadingLayer}
            type="fill"
            paint={{
              'fill-color': '#3B82F6',
              'fill-opacity': 0.24,
            }}
          />
        </GeoJSONSource>

        {/* Live user GPS puck */}
        <GeoJSONSource id={MAP_OVERLAY_IDS.userLocationSource} data={userLocationGeoJson}>
          <Layer
            id={MAP_OVERLAY_IDS.userLocationAccuracyLayer}
            type="circle"
            paint={{
              'circle-radius': 18,
              'circle-color': '#3B82F6',
              'circle-opacity': 0.2,
            }}
          />
          <Layer
            id={MAP_OVERLAY_IDS.userLocationDotLayer}
            type="circle"
            paint={{
              'circle-radius': 7.5,
              'circle-color': '#2563EB',
              'circle-stroke-color': '#FFFFFF',
              'circle-stroke-width': 2.8,
            }}
          />
        </GeoJSONSource>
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
