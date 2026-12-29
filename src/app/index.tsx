import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';

import {
  MapCanvas,
  type CameraChangeEvent,
  type MapCanvasHandle,
  type MapCanvasProps,
} from '@/components/map';
import {
  ExploreSheetContent,
  FloatingSearchBar,
  MapControlsOverlay,
  type MapControlsOverlayProps,
  NavigationHud,
  PlaceDetailSheet,
  RoutePreviewSheet,
} from '@/components/map-ui';
import { MapBottomSheet } from '@/components/sheet';
import { PH_CAMERA, TRAFFIC_CONFIG } from '@/constants/config';
import { useResolvedMapTheme } from '@/hooks/use-resolved-map-theme';
import { useTrafficFeed } from '@/hooks/use-traffic-feed';
import { useUserLocation } from '@/hooks/use-user-location';
import { bootstrapMapAssets, type MapAssetsPaths } from '@/services/map-assets';
import {
  getInstalledPackState,
  getLocalPmtilesFile,
  subscribePackState,
} from '@/services/packs';
import {
  computeOfflineRoute,
  createInitialNavProgress,
  formatSpokenManeuver,
  speakGuidance,
  stopGuidance,
  updateNavigationProgress,
} from '@/services/routing';
import {
  encodePlusCode,
  openSearchDb,
  reverseGeocode,
  searchNearbyCategory,
  searchPlaces,
} from '@/services/search';
import {
  addRecentSearch,
  clearRecentSearches,
  deleteSavedPlace,
  getPreferences,
  getRecentSearches,
  getSavedPlaces,
  initUserDb,
  savePreferences,
  upsertSavedPlace,
} from '@/services/storage';
import { useMapStore } from '@/store/useMapStore';
import type {
  LngLat,
  MapThemePreference,
  PlaceCategory,
  PlaceResult,
  SavedListId,
  SavedPlace,
  TravelMode,
  UserLocation,
  UserPreferences,
} from '@/types/map';

const NAV_KEEP_AWAKE_TAG = 'yourmaps-nav';
const EMPTY_PLACES: PlaceResult[] = [];

interface RouteErrorState {
  reason: 'web_unsupported' | 'pack_not_installed' | 'no_route' | 'error';
  message: string;
  straightLineMeters?: number;
}

function stripFileScheme(uri: string): string {
  return uri.startsWith('file://') ? uri.slice('file://'.length) : uri;
}

function userLocationToPlace(location: UserLocation): PlaceResult {
  return {
    id: 'user-location',
    name: 'Your location',
    subtitle: 'Current GPS position',
    category: 'other',
    lat: location.lat,
    lon: location.lon,
    plusCode: encodePlusCode(location.lat, location.lon),
  };
}

function fallbackOriginPlace(): PlaceResult {
  const [lon, lat] = PH_CAMERA.metroManilaCenter;
  return {
    id: 'fallback-origin',
    name: 'Metro Manila (Makati)',
    subtitle: 'Default start — enable GPS for your real location',
    category: 'landmark',
    lat,
    lon,
    plusCode: encodePlusCode(lat, lon),
  };
}

function savedStorageId(listId: SavedListId, placeId: string): string {
  return listId === 'favorites' ? placeId : `${listId}:${placeId}`;
}

function persistPrefs(partial: Partial<UserPreferences>): void {
  void savePreferences(partial).catch(() => {});
}

type LiveMapCanvasProps = Omit<MapCanvasProps, 'userLocation' | 'userHeading'> & {
  mapRef: RefObject<MapCanvasHandle | null>;
};

/**
 * Isolates frequent GPS & compass updates to the map canvas so sheets, search bar,
 * and floating controls do not re-render on every sensor tick.
 */
function LiveMapCanvas({ mapRef, ...props }: LiveMapCanvasProps) {
  const { userLocation, userHeading } = useMapStore(
    useShallow((state) => ({
      userLocation: state.userLocation,
      userHeading: state.userHeading,
    }))
  );
  return (
    <MapCanvas ref={mapRef} {...props} userLocation={userLocation} userHeading={userHeading} />
  );
}

type LiveMapControlsOverlayProps = Omit<MapControlsOverlayProps, 'bearing'>;

/**
 * Isolates frequent camera bearing updates to the floating controls overlay so
 * root MapScreen, sheets, and map canvas do not re-render on every camera move.
 */
function LiveMapControlsOverlay(props: LiveMapControlsOverlayProps) {
  const bearing = useMapStore((state) => state.viewport?.bearing ?? 0);
  return <MapControlsOverlay {...props} bearing={bearing} />;
}

export default function MapScreen() {
  const params = useLocalSearchParams<{ lat?: string; lng?: string; q?: string; name?: string }>();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const theme = useResolvedMapTheme();

  const mapRef = useRef<MapCanvasHandle>(null);
  const sheetVisibleHeight = useSharedValue(0);
  const offRouteSinceRef = useRef<number | null>(null);
  const lastRerouteAtRef = useRef<number | null>(null);
  const routeRequestRef = useRef(0);
  const navSessionRef = useRef(0);
  const navStartSpeechAtRef = useRef(0);
  const handledDeepLinkRef = useRef<string | null>(null);

  const [assets, setAssets] = useState<MapAssetsPaths | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<RouteErrorState | null>(null);

  const {
    sheetMode,
    sheetDetent,
    cameraMode,
    themePreference,
    buildings3D,
    trafficEnabled,
    voiceEnabled,
    voiceLanguage,
    selectedPlace,
    activeCategory,
    searchQuery,
    searchResults,
    routeOrigin,
    routeDestination,
    routeOptions,
    routes,
    activeRouteIndex,
    navigation,
    packState,
    savedPlaces,
    recentSearches,
  } = useMapStore(
    useShallow((state) => ({
      sheetMode: state.sheetMode,
      sheetDetent: state.sheetDetent,
      cameraMode: state.cameraMode,
      themePreference: state.themePreference,
      buildings3D: state.buildings3D,
      trafficEnabled: state.trafficEnabled,
      voiceEnabled: state.voiceEnabled,
      voiceLanguage: state.voiceLanguage,
      selectedPlace: state.selectedPlace,
      activeCategory: state.activeCategory,
      searchQuery: state.searchQuery,
      searchResults: state.searchResults,
      routeOrigin: state.routeOrigin,
      routeDestination: state.routeDestination,
      routeOptions: state.routeOptions,
      routes: state.routes,
      activeRouteIndex: state.activeRouteIndex,
      navigation: state.navigation,
      packState: state.packState,
      savedPlaces: state.savedPlaces,
      recentSearches: state.recentSearches,
    }))
  );

  const isNavigating = sheetMode === 'navigating';
  const trackingMode = isNavigating ? 'navigation' : 'active';
  const location = useUserLocation(trackingMode);

  const isTrafficZoomedIn = useMapStore(
    (state) => (state.viewport?.zoom ?? PH_CAMERA.metroManilaZoom) >= TRAFFIC_CONFIG.minZoom
  );
  const trafficFeed = useTrafficFeed(trafficEnabled, isTrafficZoomedIn);

  const basemapPath = packState.installedPaths.basemap ?? null;
  const searchDbPath = packState.installedPaths.search;
  const valhallaPath = packState.installedPaths.valhalla;

  // ---------------------------------------------------------------------------
  // Bootstrap: assets, user DB, preferences, packs
  // ---------------------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;

    bootstrapMapAssets()
      .then((paths) => {
        if (!cancelled) setAssets(paths);
      })
      .catch((error: unknown) => {
        console.warn('[YourMaps] Failed to bootstrap offline map assets', error);
      });

    (async () => {
      try {
        await initUserDb();
        const [saved, recent, prefs] = await Promise.all([
          getSavedPlaces(),
          getRecentSearches(),
          getPreferences(),
        ]);
        if (cancelled) return;
        const store = useMapStore.getState();
        store.setSavedPlaces(saved);
        store.setRecentSearches(recent);
        store.applyPreferences(prefs);
      } catch (error) {
        console.warn('[YourMaps] Failed to hydrate user data', error);
      }
    })();

    const unsubscribe = subscribePackState((state) => {
      useMapStore.getState().setPackState(state);
    });
    getInstalledPackState().catch(() => {});

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Open the full offline search DB as soon as it is installed
  useEffect(() => {
    if (searchDbPath) {
      openSearchDb(stripFileScheme(searchDbPath)).catch(() => {});
    }
  }, [searchDbPath]);

  // Always release the screen wake lock when leaving the map screen
  useEffect(() => {
    return () => {
      void deactivateKeepAwake(NAV_KEEP_AWAKE_TAG).catch(() => {});
      void stopGuidance();
    };
  }, []);

  // ---------------------------------------------------------------------------
  // Search (debounced 120ms) + category browsing
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const query = searchQuery.trim();
    if (!query && !activeCategory) {
      useMapStore.getState().setSearchResults([]);
      return;
    }

    let cancelled = false;
    const handle = setTimeout(async () => {
      const vp = useMapStore.getState().viewport;
      const center: LngLat = vp
        ? [vp.center[0], vp.center[1]]
        : [PH_CAMERA.metroManilaCenter[0], PH_CAMERA.metroManilaCenter[1]];
      try {
        const results = activeCategory
          ? await searchNearbyCategory(activeCategory, vp?.bounds, center)
          : await searchPlaces(query, center);
        if (!cancelled) useMapStore.getState().setSearchResults(results);
      } catch {
        if (!cancelled) useMapStore.getState().setSearchResults([]);
      }
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [searchQuery, activeCategory]);

  // ---------------------------------------------------------------------------
  // Fly to whichever place becomes selected (search hit, pin drop, saved place, deep link)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (!selectedPlace) return;
    const zoom = Math.max(useMapStore.getState().viewport?.zoom ?? 0, 15);
    mapRef.current?.flyTo([selectedPlace.lon, selectedPlace.lat], zoom);
  }, [selectedPlace]);

  // ---------------------------------------------------------------------------
  // Deep links: https://yourmaps.com.ph/?lat=..&lng=..&name=..  or  ?q=..
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const key = `${params.lat ?? ''}|${params.lng ?? ''}|${params.q ?? ''}`;
    if (key === '||' || handledDeepLinkRef.current === key) return;

    const lat = Number.parseFloat(params.lat ?? '');
    const lng = Number.parseFloat(params.lng ?? '');
    const validCoord =
      Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

    if (validCoord) {
      handledDeepLinkRef.current = key;
      const linkName = params.name;
      reverseGeocode(lat, lng)
        .then((place) => {
          const linked: PlaceResult = {
            ...place,
            id: `link:${lat.toFixed(5)},${lng.toFixed(5)}`,
            name: linkName?.trim() ? linkName : place.name,
            lat,
            lon: lng,
            plusCode: place.plusCode || encodePlusCode(lat, lng),
            isDroppedPin: true,
          };
          // Give the native map a moment to mount before the camera fly-to
          setTimeout(() => useMapStore.getState().selectPlace(linked), 600);
        })
        .catch(() => {});
    } else if (params.q) {
      handledDeepLinkRef.current = key;
      const store = useMapStore.getState();
      store.setSearchQuery(params.q);
      store.setSheetMode('search', 'full');
    }
  }, [params.lat, params.lng, params.q, params.name]);

  // ---------------------------------------------------------------------------
  // Route calculation (re-runs on origin/destination/mode/options change)
  // ---------------------------------------------------------------------------
  const originLat = routeOrigin?.lat;
  const originLon = routeOrigin?.lon;
  const destLat = routeDestination?.lat;
  const destLon = routeDestination?.lon;

  useEffect(() => {
    if (
      sheetMode !== 'routePreview' ||
      originLat == null ||
      originLon == null ||
      destLat == null ||
      destLon == null
    ) {
      return;
    }

    const requestId = ++routeRequestRef.current;

    void (async () => {
      await Promise.resolve();
      if (requestId !== routeRequestRef.current) return;
      setRouteLoading(true);
      setRouteError(null);

      try {
        const result = await computeOfflineRoute(
          [originLon, originLat],
          [destLon, destLat],
          routeOptions,
          voiceLanguage,
          valhallaPath ? stripFileScheme(valhallaPath) : undefined
        );
        if (requestId !== routeRequestRef.current) return;
        setRouteLoading(false);
        const store = useMapStore.getState();
        if (result.ok) {
          store.setRoutes(result.routes, 0);
          const first = result.routes[0];
          if (first) {
            mapRef.current?.fitBounds(first.bbox, {
              top: Math.max(insets.top, 16) + 32,
              bottom: 44,
              left: 44,
              right: 44,
            });
          }
        } else {
          store.setRoutes([]);
          setRouteError({
            reason: result.reason,
            message: result.message,
            straightLineMeters: result.straightLine.distanceMeters,
          });
        }
      } catch (error: unknown) {
        if (requestId !== routeRequestRef.current) return;
        setRouteLoading(false);
        useMapStore.getState().setRoutes([]);
        setRouteError({
          reason: 'error',
          message: error instanceof Error ? error.message : 'Unable to calculate route.',
        });
      }
    })();
    // `routeOptions` is intentionally decomposed so unrelated store updates don't recompute routes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sheetMode,
    originLat,
    originLon,
    destLat,
    destLon,
    routeOptions.mode,
    routeOptions.avoidTolls,
    routeOptions.avoidFerries,
    valhallaPath,
  ]);

  // ---------------------------------------------------------------------------
  // Live turn-by-turn updates from GPS (subscribed directly to avoid full-screen re-renders)
  // ---------------------------------------------------------------------------
  useEffect(() => {
    if (sheetMode !== 'navigating') return;

    let cancelled = false;
    const sessionId = ++navSessionRef.current;

    const processNavigationFix = (loc: UserLocation, isInitialFix = false) => {
      if (cancelled || sessionId !== navSessionRef.current) return;
      const state = useMapStore.getState();
      if (state.sheetMode !== 'navigating') return;
      const route = state.routes[state.activeRouteIndex];
      const nav = state.navigation;
      if (!route || !nav) return;

      const nowMs = Date.now();
      const result = updateNavigationProgress(
        route,
        nav,
        [loc.lon, loc.lat],
        loc.speedMps ?? 0,
        nowMs,
        offRouteSinceRef.current,
        state.voiceLanguage,
        lastRerouteAtRef.current
      );

      offRouteSinceRef.current = result.offRouteSinceMs;
      lastRerouteAtRef.current = result.lastRerouteAtMs ?? null;
      state.updateNavigation(result.progress);

      // Avoid duplicating/interrupting the initial maneuver cue already spoken by handleStartNavigation
      const suppressDuplicateStartCue =
        isInitialFix &&
        !result.shouldReroute &&
        !result.hasArrived &&
        nowMs - navStartSpeechAtRef.current < 3000;

      if (result.speechText && !suppressDuplicateStartCue) {
        void speakGuidance(result.speechText, {
          enabled: state.voiceEnabled,
          language: state.voiceLanguage,
          urgent: result.isUrgentSpeech,
        });
      }

      if (result.hasArrived) {
        offRouteSinceRef.current = null;
        lastRerouteAtRef.current = null;
        void deactivateKeepAwake(NAV_KEEP_AWAKE_TAG).catch(() => {});
        state.clearRoutes();
        state.setCameraMode('follow');
        return;
      }

      if (result.shouldReroute && state.routeDestination) {
        const dest = state.routeDestination;
        const from: LngLat = [loc.lon, loc.lat];
        const currentValhalla = state.packState.installedPaths.valhalla;
        computeOfflineRoute(
          from,
          [dest.lon, dest.lat],
          state.routeOptions,
          state.voiceLanguage,
          currentValhalla ? stripFileScheme(currentValhalla) : undefined
        )
          .then((reroute) => {
            if (cancelled || sessionId !== navSessionRef.current) return;
            const latest = useMapStore.getState();
            if (latest.sheetMode !== 'navigating' || !latest.navigation) return;
            if (reroute.ok && reroute.routes[0]) {
              latest.setRoutes(reroute.routes, 0);
              offRouteSinceRef.current = null;
              latest.updateNavigation(createInitialNavProgress(reroute.routes[0]));
            } else {
              offRouteSinceRef.current = null;
              latest.updateNavigation({ isRerouting: false });
            }
          })
          .catch(() => {
            if (cancelled || sessionId !== navSessionRef.current) return;
            const latest = useMapStore.getState();
            if (latest.sheetMode !== 'navigating' || !latest.navigation) return;
            offRouteSinceRef.current = null;
            latest.updateNavigation({ isRerouting: false });
          });
      }
    };

    const initialLoc = useMapStore.getState().userLocation;
    if (initialLoc) {
      processNavigationFix(initialLoc, true);
    }

    let lastLoc = initialLoc;
    const unsubscribe = useMapStore.subscribe((state) => {
      if (state.userLocation && state.userLocation !== lastLoc) {
        lastLoc = state.userLocation;
        processNavigationFix(state.userLocation, false);
      }
    });

    return () => {
      cancelled = true;
      navSessionRef.current += 1;
      lastRerouteAtRef.current = null;
      unsubscribe();
    };
  }, [sheetMode]);

  // ---------------------------------------------------------------------------
  // Handlers
  // ---------------------------------------------------------------------------
  function selectPlaceFromList(place: PlaceResult) {
    Keyboard.dismiss();
    const store = useMapStore.getState();
    store.selectPlace(place);
    if (!store.activeCategory) {
      addRecentSearch({
        id: `${Date.now()}-${place.id}`,
        query: place.name,
        place,
        timestamp: Date.now(),
      })
        .then((list) => useMapStore.getState().setRecentSearches(list))
        .catch(() => {});
    }
  }

  const dropPinAt = useCallback(async (coord: LngLat, withHaptic: boolean) => {
    if (withHaptic && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
    const [lon, lat] = coord;
    try {
      const place = await reverseGeocode(lat, lon);
      useMapStore.getState().selectPlace({
        ...place,
        id: `pin:${lat.toFixed(5)},${lon.toFixed(5)}`,
        lat,
        lon,
        plusCode: place.plusCode || encodePlusCode(lat, lon),
        isDroppedPin: true,
      });
    } catch {
      useMapStore.getState().selectPlace({
        id: `pin:${lat.toFixed(5)},${lon.toFixed(5)}`,
        name: 'Dropped pin',
        subtitle: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
        category: 'other',
        lat,
        lon,
        plusCode: encodePlusCode(lat, lon),
        isDroppedPin: true,
      });
    }
  }, []);

  const handlePressMap = useCallback(async (coord: LngLat) => {
    const store = useMapStore.getState();
    Keyboard.dismiss();

    if (store.sheetMode === 'navigating') return;

    // Tapping empty map dismisses any open place / search panel (Google Maps behaviour)
    if (store.sheetMode === 'place') {
      store.clearSelectedPlace();
      return;
    }
    if (store.sheetMode === 'search') {
      store.setSheetMode(store.searchQuery || store.activeCategory ? 'search' : 'explore', 'peek');
      return;
    }
    if (store.sheetMode !== 'explore') return;

    // Tap on an offline POI (within ~40 m) opens its details
    try {
      const place = await reverseGeocode(coord[1], coord[0]);
      if (place.distanceMeters != null && place.distanceMeters <= 40 && place.category !== 'other') {
        useMapStore.getState().selectPlace({ ...place, isDroppedPin: false });
      }
    } catch {
      // ignore
    }
  }, []);

  const handleMapPress = useCallback(
    (coord: LngLat) => {
      void handlePressMap(coord);
    },
    [handlePressMap]
  );

  const handleMapLongPress = useCallback(
    (coord: LngLat) => {
      void dropPinAt(coord, true);
    },
    [dropPinAt]
  );

  const handleMapSelectPlace = useCallback((place: PlaceResult) => {
    useMapStore.getState().selectPlace(place);
  }, []);

  const handleMapCameraChange = useCallback((event: CameraChangeEvent) => {
    useMapStore.getState().setViewport({
      center: event.center,
      zoom: event.zoom,
      bearing: event.bearing,
      pitch: event.pitch,
      bounds: event.bounds,
    });
  }, []);

  const handleMapUserDragStart = useCallback(() => {
    const store = useMapStore.getState();
    if (store.cameraMode !== 'free') store.setCameraMode('free');
  }, []);

  const handleMapSelectRouteIndex = useCallback((index: number) => {
    useMapStore.getState().setActiveRouteIndex(index);
  }, []);

  function handleFocusSearch() {
    const store = useMapStore.getState();
    if (store.sheetMode !== 'search') {
      store.setSheetMode('search', 'full');
    } else if (store.sheetDetent === 'peek') {
      store.setSheetDetent('mid');
    }
  }

  function handleChangeQuery(text: string) {
    const store = useMapStore.getState();
    store.setSearchQuery(text);
    if (store.activeCategory) store.setActiveCategory(null);
    if (store.sheetMode !== 'search') store.setSheetMode('search', 'full');
  }

  async function handleSubmitQuery() {
    const query = useMapStore.getState().searchQuery.trim();
    if (!query) return;
    Keyboard.dismiss();
    const vp = useMapStore.getState().viewport;
    const center: LngLat = vp
      ? [vp.center[0], vp.center[1]]
      : [PH_CAMERA.metroManilaCenter[0], PH_CAMERA.metroManilaCenter[1]];
    try {
      const results = await searchPlaces(query, center);
      const top = results[0];
      if (top) {
        selectPlaceFromList(top);
      }
    } catch {
      // ignore
    }
  }

  function handleClearSearch() {
    const store = useMapStore.getState();
    store.setSearchQuery('');
    store.setActiveCategory(null);
    store.setSearchResults([]);
    store.setSheetMode('explore', 'peek');
    Keyboard.dismiss();
  }

  function handleSelectCategory(category: PlaceCategory) {
    const store = useMapStore.getState();
    Keyboard.dismiss();
    if (store.activeCategory === category) {
      store.setActiveCategory(null);
      store.setSheetMode('explore', 'peek');
      return;
    }
    store.setSearchQuery('');
    store.setActiveCategory(category);
    store.setSheetMode('search', 'mid');
  }

  function handleClosePlace() {
    const store = useMapStore.getState();
    store.clearSelectedPlace();
    if (store.searchQuery.trim() || store.activeCategory) {
      store.setSheetMode('search', 'mid');
    }
  }

  async function handleToggleSave(place: PlaceResult, listId: SavedListId = 'favorites') {
    const store = useMapStore.getState();
    try {
      if (listId === 'favorites') {
        const existing = store.savedPlaces.find(
          (p) => p.listId === 'favorites' && p.id === place.id
        );
        if (existing) {
          store.setSavedPlaces(await deleteSavedPlace(existing.id));
          return;
        }
      }
      const entry: SavedPlace = {
        ...place,
        id: savedStorageId(listId, place.id),
        listId,
        savedAt: Date.now(),
      };
      store.setSavedPlaces(await upsertSavedPlace(entry));
      if (Platform.OS !== 'web') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (error) {
      console.warn('[YourMaps] Failed to update saved places', error);
    }
  }

  function openSavedShortcut(listId: 'home' | 'work') {
    const saved = useMapStore.getState().savedPlaces.find((p) => p.listId === listId);
    if (!saved) {
      router.push('/saved');
      return;
    }
    const original: PlaceResult = {
      ...saved,
      id: saved.id.replace(/^(home|work):/, ''),
    };
    useMapStore.getState().selectPlace(original);
  }

  function handleDirections(place: PlaceResult) {
    const store = useMapStore.getState();
    const origin = store.userLocation
      ? userLocationToPlace(store.userLocation)
      : fallbackOriginPlace();
    store.setCameraMode('free');
    store.setRoutes([]);
    store.setRouteOrigin(origin);
    store.setRouteDestination(place);
    store.setSheetMode('routePreview', 'mid');
  }

  function handleCloseRoutePreview() {
    const store = useMapStore.getState();
    routeRequestRef.current += 1;
    setRouteLoading(false);
    setRouteError(null);
    store.setRoutes([]);
    store.setRouteDestination(null);
    store.setSheetMode(store.selectedPlace ? 'place' : 'explore', 'mid');
  }

  function handleChangeTravelMode(mode: TravelMode) {
    useMapStore.getState().setTravelMode(mode);
    persistPrefs({ defaultTravelMode: mode, avoidTolls: useMapStore.getState().routeOptions.avoidTolls });
  }

  function handleStartNavigation() {
    const store = useMapStore.getState();
    const route = store.routes[store.activeRouteIndex];
    if (!route) return;

    offRouteSinceRef.current = null;
    lastRerouteAtRef.current = null;
    store.setNavigation(createInitialNavProgress(route));
    void activateKeepAwakeAsync(NAV_KEEP_AWAKE_TAG).catch(() => {});
    location.start();

    const firstStep = route.steps[0];
    if (firstStep) {
      navStartSpeechAtRef.current = Date.now();
      void speakGuidance(formatSpokenManeuver(firstStep, firstStep.lengthMeters, store.voiceLanguage), {
        enabled: store.voiceEnabled,
        language: store.voiceLanguage,
        urgent: true,
      });
    }
  }

  function handleExitNavigation() {
    navSessionRef.current += 1;
    navStartSpeechAtRef.current = 0;
    useMapStore.getState().stopNavigation();
    offRouteSinceRef.current = null;
    lastRerouteAtRef.current = null;
    void deactivateKeepAwake(NAV_KEEP_AWAKE_TAG).catch(() => {});
    void stopGuidance();
  }

  function handleRecenter() {
    location.start();
    useMapStore.getState().cycleCameraMode();
  }

  function handleCycleTheme() {
    const store = useMapStore.getState();
    const order: MapThemePreference[] = ['auto', 'light', 'dark'];
    const next = order[(order.indexOf(store.themePreference) + 1) % order.length];
    store.setThemePreference(next);
    persistPrefs({ themePreference: next });
  }

  function handleToggle3D() {
    const store = useMapStore.getState();
    const next = !store.buildings3D;
    store.setBuildings3D(next);
    persistPrefs({ buildings3D: next });
    mapRef.current?.easeTo({
      pitch: next ? 55 : 0,
      zoom: next ? Math.max(store.viewport?.zoom ?? 15, 15.5) : undefined,
      duration: 600,
    });
  }

  function handleToggleTraffic() {
    const store = useMapStore.getState();
    const next = !store.trafficEnabled;
    store.setTrafficEnabled(next);
    persistPrefs({ trafficEnabled: next });
    if (Platform.OS !== 'web') {
      void Haptics.selectionAsync().catch(() => {});
    }
  }

  function handleToggleVoice() {
    const store = useMapStore.getState();
    const next = !store.voiceEnabled;
    store.setVoiceEnabled(next);
    persistPrefs({ voiceEnabled: next });
    if (!next) void stopGuidance();
  }

  function handleToggleVoiceLanguage() {
    const store = useMapStore.getState();
    const next = store.voiceLanguage === 'en' ? 'tl' : 'en';
    store.setVoiceLanguage(next);
    persistPrefs({ voiceLanguage: next });
  }

  function handleToggleNavCamera() {
    const store = useMapStore.getState();
    store.setCameraMode(store.cameraMode === 'compass3d' ? 'follow' : 'compass3d');
  }

  function handleClearRecents() {
    clearRecentSearches()
      .then(() => useMapStore.getState().setRecentSearches([]))
      .catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Derived layout values
  // ---------------------------------------------------------------------------
  const searchBarClearance = Math.max(insets.top, 12) + 6 + 50 + 10 + 42 + 6;
  const detentHeights = {
    full: Math.max(360, windowHeight - searchBarClearance),
  };

  const bottomPadding = isNavigating
    ? 170
    : sheetDetent === 'peek'
      ? Math.round(windowHeight * 0.19) + insets.bottom
      : Math.round(windowHeight * 0.48);
  const topPadding = isNavigating
    ? 150
    : sheetMode === 'routePreview'
      ? Math.max(insets.top, 16)
      : searchBarClearance;

  const isSaved = selectedPlace
    ? savedPlaces.some((p) => p.listId === 'favorites' && p.id === selectedPlace.id)
    : false;

  const activeRoute = routes[activeRouteIndex] ?? null;
  const localPmtilesFile =
    Platform.OS === 'web' ? (getLocalPmtilesFile() as globalThis.File | null) : null;

  return (
    <View style={[styles.root, { backgroundColor: theme === 'dark' ? '#0B0F19' : '#E8EEF4' }]}>
      {assets ? (
        <LiveMapCanvas
          mapRef={mapRef}
          theme={theme}
          buildings3D={buildings3D}
          trafficTileUrl={trafficFeed.activeTileUrl}
          trafficSessionKey={trafficFeed.sessionKey}
          pmtilesSource={basemapPath}
          localPmtilesFile={localPmtilesFile}
          assets={assets}
          cameraMode={cameraMode}
          routes={routes}
          activeRouteIndex={activeRouteIndex}
          selectedPlace={selectedPlace}
          searchResults={sheetMode === 'search' ? searchResults : EMPTY_PLACES}
          savedPlaces={savedPlaces}
          bottomPadding={bottomPadding}
          topPadding={topPadding}
          onPressMap={handleMapPress}
          onLongPressMap={handleMapLongPress}
          onSelectPlace={handleMapSelectPlace}
          onCameraChange={handleMapCameraChange}
          onUserDragStart={handleMapUserDragStart}
          onSelectRouteIndex={handleMapSelectRouteIndex}
        />
      ) : (
        <View style={styles.loading}>
          <Text style={[styles.loadingText, { color: theme === 'dark' ? '#CBD5E1' : '#475569' }]}>
            Preparing offline map…
          </Text>
        </View>
      )}

      <FloatingSearchBar
        theme={theme}
        sheetMode={sheetMode}
        query={searchQuery}
        activeCategory={activeCategory}
        packStatus={packState.status}
        onChangeQuery={handleChangeQuery}
        onSubmitQuery={() => void handleSubmitQuery()}
        onFocusSearch={handleFocusSearch}
        onClearSearch={handleClearSearch}
        onSelectCategory={handleSelectCategory}
        onPressSaved={() => router.push('/saved')}
        onPressPacks={() => router.push('/packs')}
        onPressSettings={() => router.push('/settings')}
      />

      <LiveMapControlsOverlay
        theme={theme}
        themePreference={themePreference}
        cameraMode={cameraMode}
        buildings3D={buildings3D}
        trafficEnabled={trafficEnabled}
        trafficStatus={trafficFeed.status}
        sheetMode={sheetMode}
        sheetVisibleHeight={sheetVisibleHeight}
        onResetNorth={() => mapRef.current?.resetNorth()}
        onToggle3D={handleToggle3D}
        onToggleTraffic={handleToggleTraffic}
        onRetryTraffic={trafficFeed.retry}
        onCycleTheme={handleCycleTheme}
        onPressRecenter={handleRecenter}
      />

      <MapBottomSheet
        theme={theme}
        detent={sheetDetent}
        onDetentChange={(detent) => useMapStore.getState().setSheetDetent(detent)}
        detentHeights={detentHeights}
        visibleHeight={sheetVisibleHeight}
        hidden={isNavigating}>
        {sheetMode === 'place' && selectedPlace ? (
          <PlaceDetailSheet
            theme={theme}
            place={selectedPlace}
            isSaved={isSaved}
            onDirections={handleDirections}
            onToggleSave={(place, listId) => void handleToggleSave(place, listId)}
            onClose={handleClosePlace}
          />
        ) : sheetMode === 'routePreview' ? (
          <RoutePreviewSheet
            theme={theme}
            origin={routeOrigin}
            destination={routeDestination}
            routeOptions={routeOptions}
            routes={routes}
            activeRouteIndex={activeRouteIndex}
            isLoading={routeLoading}
            routeError={routeError}
            onSwapEndpoints={() => useMapStore.getState().swapRouteEndpoints()}
            onChangeTravelMode={handleChangeTravelMode}
            onToggleAvoidTolls={() => {
              const next = !useMapStore.getState().routeOptions.avoidTolls;
              useMapStore.getState().setRouteOptions({ avoidTolls: next });
              persistPrefs({ avoidTolls: next });
            }}
            onToggleAvoidFerries={() => {
              const next = !useMapStore.getState().routeOptions.avoidFerries;
              useMapStore.getState().setRouteOptions({ avoidFerries: next });
              persistPrefs({ avoidFerries: next });
            }}
            onSelectRouteIndex={(index) => useMapStore.getState().setActiveRouteIndex(index)}
            onStartNavigation={handleStartNavigation}
            onPressDownloadPacks={() => router.push('/packs')}
            onClose={handleCloseRoutePreview}
          />
        ) : sheetMode === 'navigating' ? null : (
          <ExploreSheetContent
            theme={theme}
            query={searchQuery}
            activeCategory={activeCategory}
            searchResults={searchResults}
            recentSearches={recentSearches}
            savedPlaces={savedPlaces}
            packState={packState}
            onSelectPlace={selectPlaceFromList}
            onSelectRecentQuery={(query) => {
              const store = useMapStore.getState();
              store.setSearchQuery(query);
              store.setSheetMode('search', 'full');
            }}
            onClearRecentSearches={handleClearRecents}
            onPressHome={() => openSavedShortcut('home')}
            onPressWork={() => openSavedShortcut('work')}
            onPressSaved={() => router.push('/saved')}
            onPressOfflinePacks={() => router.push('/packs')}
          />
        )}
      </MapBottomSheet>

      {isNavigating && navigation && activeRoute ? (
        <NavigationHud
          theme={theme}
          route={activeRoute}
          progress={navigation}
          cameraMode={cameraMode}
          voiceEnabled={voiceEnabled}
          voiceLanguage={voiceLanguage}
          onToggleVoice={handleToggleVoice}
          onToggleVoiceLanguage={handleToggleVoiceLanguage}
          onToggle2D3D={handleToggleNavCamera}
          onRecenter={() => useMapStore.getState().setCameraMode('compass3d')}
          onExitNavigation={handleExitNavigation}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  loading: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
