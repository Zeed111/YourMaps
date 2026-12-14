import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import {
  CircularHeadingFilter,
  PositionFilter,
} from '@/services/location/locationStabilizer';
import { useMapStore } from '@/store/useMapStore';
import type { UserLocation } from '@/types/map';

export type LocationPermissionState = 'unknown' | 'granted' | 'denied';
export type LocationTrackingMode = 'navigation' | 'active';

function toUserLocation(loc: Location.LocationObject): UserLocation {
  const { latitude, longitude, accuracy, speed, heading } = loc.coords;
  return {
    lat: latitude,
    lon: longitude,
    accuracyMeters: accuracy ?? undefined,
    speedMps: speed != null && speed >= 0 ? speed : undefined,
    headingDegrees: heading != null && heading >= 0 ? heading : undefined,
    timestamp: loc.timestamp,
  };
}

function getWatchOptions(trackingMode: LocationTrackingMode): Location.LocationOptions {
  if (trackingMode === 'navigation') {
    return {
      accuracy: Location.Accuracy.BestForNavigation,
      timeInterval: 1000,
      distanceInterval: 0,
      mayShowUserSettingsDialog: false,
    };
  }
  return {
    accuracy: Location.Accuracy.High,
    timeInterval: 1500,
    distanceInterval: 0,
    mayShowUserSettingsDialog: false,
  };
}

/**
 * Streams stabilized GPS position + compass heading into the map store with
 * battery-aware tiered cadence and automatic background sensor pause.
 */
export function useUserLocation(trackingMode: LocationTrackingMode) {
  const setUserLocation = useMapStore((state) => state.setUserLocation);
  const setUserHeading = useMapStore((state) => state.setUserHeading);
  const [permission, setPermission] = useState<LocationPermissionState>('unknown');
  const [webActive, setWebActive] = useState(false);
  const [appState, setAppState] = useState<string>(() => AppState.currentState ?? 'active');

  const positionFilterRef = useRef(new PositionFilter());
  const headingFilterRef = useRef(new CircularHeadingFilter());
  const latestPosRef = useRef<UserLocation | null>(null);
  const permissionGrantedRef = useRef(false);
  const hasRequestedPermissionRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', setAppState);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    // Only track foreground watchers while active; on Android expo-location pauses
    // foreground watches on background anyway and requesting permissions off-foreground
    // can trigger a GrantPermissionsActivity launch storm.
    const shouldTrackPosition = appState === 'active';
    if (!shouldTrackPosition) return;

    let cancelled = false;
    let positionSub: Location.LocationSubscription | null = null;
    let headingSub: Location.LocationSubscription | null = null;

    (async () => {
      try {
        if (!permissionGrantedRef.current) {
          let perm = await Location.getForegroundPermissionsAsync();
          if (cancelled) return;

          if (perm.status !== 'granted') {
            if (hasRequestedPermissionRef.current) {
              setPermission('denied');
              return;
            }
            hasRequestedPermissionRef.current = true;
            perm = await Location.requestForegroundPermissionsAsync();
            if (cancelled) return;
          }

          if (perm.status !== 'granted') {
            setPermission('denied');
            return;
          }

          permissionGrantedRef.current = true;
          setPermission('granted');
        }

        // Instant startup seed before cold GNSS lock completes
        if (!useMapStore.getState().userLocation) {
          const lastKnown = await Location.getLastKnownPositionAsync({
            maxAge: 120_000,
            requiredAccuracy: 250,
          }).catch(() => null);
          if (!cancelled && lastKnown && !useMapStore.getState().userLocation) {
            const seeded = positionFilterRef.current.accept(toUserLocation(lastKnown));
            if (seeded) {
              latestPosRef.current = seeded;
              setUserLocation(seeded);
            }
          }
        }

        const pos = await Location.watchPositionAsync(
          getWatchOptions(trackingMode),
          (loc) => {
            const accepted = positionFilterRef.current.accept(toUserLocation(loc));
            if (!accepted) return;

            latestPosRef.current = accepted;
            setUserLocation(accepted);

            // While cruising >= 1.8 m/s, fuse GPS travel course directly into heading
            if (
              accepted.speedMps != null &&
              accepted.speedMps >= 1.8 &&
              accepted.headingDegrees != null
            ) {
              const smoothed = headingFilterRef.current.update({
                rawHeadingDeg: null,
                speedMps: accepted.speedMps,
                gpsCourseDeg: accepted.headingDegrees,
                cameraMode: useMapStore.getState().cameraMode,
                nowMs: Date.now(),
              });
              if (smoothed !== null) {
                setUserHeading(smoothed);
              }
            }
          }
        );
        if (cancelled) {
          pos.remove();
          return;
        }
        positionSub = pos;

        const head = await Location.watchHeadingAsync((h) => {
          const latestPos = latestPosRef.current;
          // Suppress noisy magnetometer jitter while moving at cruising speed with valid GPS course
          if (
            latestPos?.speedMps != null &&
            latestPos.speedMps >= 2.5 &&
            latestPos.headingDegrees != null
          ) {
            return;
          }
          const degrees = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
          const smoothed = headingFilterRef.current.update({
            rawHeadingDeg: degrees,
            accuracyLevel: h.accuracy,
            speedMps: latestPos?.speedMps,
            gpsCourseDeg: latestPos?.headingDegrees,
            cameraMode: useMapStore.getState().cameraMode,
            nowMs: Date.now(),
          });
          if (smoothed !== null) {
            setUserHeading(smoothed);
          }
        });
        if (cancelled) {
          head.remove();
          return;
        }
        headingSub = head;
      } catch {
        if (!cancelled) setPermission('denied');
      }
    })();

    return () => {
      cancelled = true;
      positionSub?.remove();
      headingSub?.remove();
    };
  }, [appState, trackingMode, setUserLocation, setUserHeading]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !webActive) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    const highAccuracy = trackingMode === 'navigation';
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setPermission('granted');
        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        const accepted = positionFilterRef.current.accept({
          lat: latitude,
          lon: longitude,
          accuracyMeters: accuracy ?? undefined,
          speedMps: speed != null && speed >= 0 ? speed : undefined,
          headingDegrees:
            heading != null && Number.isFinite(heading) && heading >= 0 ? heading : undefined,
          timestamp: pos.timestamp,
        });
        if (accepted) {
          latestPosRef.current = accepted;
          setUserLocation(accepted);
        }
      },
      () => setPermission('denied'),
      { enableHighAccuracy: highAccuracy, maximumAge: highAccuracy ? 1200 : 3000, timeout: 20000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [webActive, trackingMode, setUserLocation]);

  return {
    permission,
    /** Starts location tracking on Web (no-op on native where tracking auto-starts). */
    start: () => {
      if (Platform.OS !== 'web') return;
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setPermission('denied');
        return;
      }
      setWebActive(true);
    },
  };
}
