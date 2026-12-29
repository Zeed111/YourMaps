import { create } from 'zustand';

import type {
  CameraMode,
  CameraViewport,
  ComputedRoute,
  MapThemePreference,
  NavigationProgress,
  PackProgressState,
  PlaceCategory,
  PlaceResult,
  RecentSearch,
  RouteOptions,
  SavedPlace,
  SheetDetent,
  SheetMode,
  TravelMode,
  UserLocation,
  UserPreferences,
  VoiceLanguage,
} from '@/types/map';

const INITIAL_PACK_STATE: PackProgressState = {
  status: 'not_installed',
  bytesDownloaded: 0,
  bytesTotal: 0,
  extractProgress: 0,
  installedPaths: {},
};

const INITIAL_ROUTE_OPTIONS: RouteOptions = {
  mode: 'car',
  avoidTolls: false,
  avoidFerries: false,
};

export interface MapStoreState {
  // Sheet & UI mode
  sheetMode: SheetMode;
  sheetDetent: SheetDetent;

  // Map appearance & camera
  cameraMode: CameraMode;
  themePreference: MapThemePreference;
  buildings3D: boolean;
  trafficEnabled: boolean;
  viewport: CameraViewport | null;

  // Voice & navigation settings
  voiceEnabled: boolean;
  voiceLanguage: VoiceLanguage;

  // Live GPS & compass
  userLocation: UserLocation | null;
  userHeading: number | null;

  // Place selection & search
  selectedPlace: PlaceResult | null;
  activeCategory: PlaceCategory | null;
  searchQuery: string;
  searchResults: PlaceResult[];

  // Routing & active turn-by-turn navigation
  routeOrigin: PlaceResult | null;
  routeDestination: PlaceResult | null;
  routeOptions: RouteOptions;
  routes: ComputedRoute[];
  activeRouteIndex: number;
  navigation: NavigationProgress | null;

  // Offline packs & persisted user data
  packState: PackProgressState;
  savedPlaces: SavedPlace[];
  recentSearches: RecentSearch[];

  // Actions
  setSheetMode: (mode: SheetMode, detent?: SheetDetent) => void;
  setSheetDetent: (detent: SheetDetent) => void;
  setCameraMode: (mode: CameraMode) => void;
  cycleCameraMode: () => void;
  setViewport: (viewport: CameraViewport) => void;
  setThemePreference: (pref: MapThemePreference) => void;
  setBuildings3D: (enabled: boolean) => void;
  setTrafficEnabled: (enabled: boolean) => void;
  setVoiceEnabled: (enabled: boolean) => void;
  setVoiceLanguage: (lang: VoiceLanguage) => void;
  setUserLocation: (location: UserLocation | null) => void;
  setUserHeading: (heading: number | null) => void;

  selectPlace: (place: PlaceResult | null, openSheet?: boolean) => void;
  clearSelectedPlace: () => void;
  setActiveCategory: (category: PlaceCategory | null) => void;
  setSearchQuery: (query: string) => void;
  setSearchResults: (results: PlaceResult[]) => void;

  setRouteOrigin: (origin: PlaceResult | null) => void;
  setRouteDestination: (destination: PlaceResult | null) => void;
  swapRouteEndpoints: () => void;
  setRouteOptions: (partial: Partial<RouteOptions>) => void;
  setTravelMode: (mode: TravelMode) => void;
  setRoutes: (routes: ComputedRoute[], activeIndex?: number) => void;
  setActiveRouteIndex: (index: number) => void;
  clearRoutes: () => void;

  setNavigation: (progress: NavigationProgress | null) => void;
  updateNavigation: (partial: Partial<NavigationProgress>) => void;
  stopNavigation: () => void;

  setPackState: (state: PackProgressState) => void;
  updatePackState: (partial: Partial<PackProgressState>) => void;

  setSavedPlaces: (places: SavedPlace[]) => void;
  setRecentSearches: (searches: RecentSearch[]) => void;
  applyPreferences: (prefs: Partial<UserPreferences>) => void;
}

export const useMapStore = create<MapStoreState>()((set) => ({
  sheetMode: 'explore',
  sheetDetent: 'peek',

  cameraMode: 'free',
  themePreference: 'auto',
  buildings3D: false,
  trafficEnabled: false,
  viewport: null,

  voiceEnabled: true,
  voiceLanguage: 'en',

  userLocation: null,
  userHeading: null,

  selectedPlace: null,
  activeCategory: null,
  searchQuery: '',
  searchResults: [],

  routeOrigin: null,
  routeDestination: null,
  routeOptions: INITIAL_ROUTE_OPTIONS,
  routes: [],
  activeRouteIndex: 0,
  navigation: null,

  packState: INITIAL_PACK_STATE,
  savedPlaces: [],
  recentSearches: [],

  setSheetMode: (sheetMode, detent) =>
    set((state) => ({
      sheetMode,
      sheetDetent: detent ?? state.sheetDetent,
    })),

  setSheetDetent: (sheetDetent) => set({ sheetDetent }),

  setCameraMode: (cameraMode) => set({ cameraMode }),

  cycleCameraMode: () =>
    set((state) => {
      const next: CameraMode =
        state.cameraMode === 'free'
          ? 'follow'
          : state.cameraMode === 'follow'
            ? 'compass3d'
            : 'follow';
      return { cameraMode: next };
    }),

  setViewport: (viewport) => set({ viewport }),

  setThemePreference: (themePreference) => set({ themePreference }),

  setBuildings3D: (buildings3D) => set({ buildings3D }),

  setTrafficEnabled: (trafficEnabled) => set({ trafficEnabled }),

  setVoiceEnabled: (voiceEnabled) => set({ voiceEnabled }),

  setVoiceLanguage: (voiceLanguage) => set({ voiceLanguage }),

  setUserLocation: (userLocation) => set({ userLocation }),

  setUserHeading: (userHeading) => set({ userHeading }),

  selectPlace: (selectedPlace, openSheet = true) =>
    set((state) => ({
      selectedPlace,
      ...(openSheet && selectedPlace
        ? { sheetMode: 'place' as const, sheetDetent: 'mid' as const }
        : !selectedPlace && state.sheetMode === 'place'
          ? { sheetMode: 'explore' as const, sheetDetent: 'peek' as const }
          : {}),
    })),

  clearSelectedPlace: () =>
    set((state) => ({
      selectedPlace: null,
      sheetMode: state.sheetMode === 'place' ? 'explore' : state.sheetMode,
      sheetDetent: state.sheetMode === 'place' ? 'peek' : state.sheetDetent,
    })),

  setActiveCategory: (activeCategory) => set({ activeCategory }),

  setSearchQuery: (searchQuery) => set({ searchQuery }),

  setSearchResults: (searchResults) => set({ searchResults }),

  setRouteOrigin: (routeOrigin) => set({ routeOrigin }),

  setRouteDestination: (routeDestination) => set({ routeDestination }),

  swapRouteEndpoints: () =>
    set((state) => ({
      routeOrigin: state.routeDestination,
      routeDestination: state.routeOrigin,
    })),

  setRouteOptions: (partial) =>
    set((state) => ({
      routeOptions: { ...state.routeOptions, ...partial },
    })),

  setTravelMode: (mode) =>
    set((state) => ({
      routeOptions: {
        ...state.routeOptions,
        mode,
        // Automatically enforce PH <400cc expressway ban when switching to moto_small
        avoidTolls: mode === 'moto_small' ? true : state.routeOptions.avoidTolls,
      },
    })),

  setRoutes: (routes, activeIndex = 0) =>
    set({
      routes,
      activeRouteIndex: Math.max(0, Math.min(activeIndex, Math.max(0, routes.length - 1))),
    }),

  setActiveRouteIndex: (activeRouteIndex) => set({ activeRouteIndex }),

  clearRoutes: () =>
    set({
      routes: [],
      activeRouteIndex: 0,
      routeDestination: null,
      navigation: null,
      sheetMode: 'explore',
      sheetDetent: 'peek',
    }),

  setNavigation: (navigation) =>
    set((state) => ({
      navigation,
      sheetMode: navigation ? 'navigating' : state.sheetMode === 'navigating' ? 'explore' : state.sheetMode,
      sheetDetent: navigation ? 'peek' : state.sheetDetent,
      cameraMode: navigation ? 'compass3d' : state.cameraMode,
    })),

  updateNavigation: (partial) =>
    set((state) => ({
      navigation: state.navigation ? { ...state.navigation, ...partial } : null,
    })),

  stopNavigation: () =>
    set({
      navigation: null,
      sheetMode: 'routePreview',
      sheetDetent: 'mid',
      cameraMode: 'follow',
    }),

  setPackState: (packState) => set({ packState }),

  updatePackState: (partial) =>
    set((state) => ({
      packState: {
        ...state.packState,
        ...partial,
        installedPaths: partial.installedPaths
          ? { ...state.packState.installedPaths, ...partial.installedPaths }
          : state.packState.installedPaths,
      },
    })),

  setSavedPlaces: (savedPlaces) => set({ savedPlaces }),

  setRecentSearches: (recentSearches) => set({ recentSearches }),

  applyPreferences: (prefs) =>
    set((state) => ({
      themePreference: prefs.themePreference ?? state.themePreference,
      buildings3D: prefs.buildings3D ?? state.buildings3D,
      trafficEnabled: prefs.trafficEnabled ?? state.trafficEnabled,
      voiceEnabled: prefs.voiceEnabled ?? state.voiceEnabled,
      voiceLanguage: prefs.voiceLanguage ?? state.voiceLanguage,
      routeOptions: {
        mode: prefs.defaultTravelMode ?? state.routeOptions.mode,
        avoidTolls: prefs.avoidTolls ?? state.routeOptions.avoidTolls,
        avoidFerries: prefs.avoidFerries ?? state.routeOptions.avoidFerries,
      },
    })),
}));
