import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { useMapStore } from '@/store/useMapStore';

export type LocationPermissionState = 'unknown' | 'granted' | 'denied';

function angleDiff(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/**
 * Streams GPS position + compass heading into the map store.
 * - Native: starts on mount (foreground permission prompt), re-subscribes with
 *   higher accuracy / faster cadence while `highAccuracy` (active navigation).
 * - Web: starts lazily via the returned `start()` (e.g. when the user taps Recenter).
 */
export function useUserLocation(highAccuracy: boolean) {
  const setUserLocation = useMapStore((state) => state.setUserLocation);
  const setUserHeading = useMapStore((state) => state.setUserHeading);
  const [permission, setPermission] = useState<LocationPermissionState>('unknown');
  const [webActive, setWebActive] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    let cancelled = false;
    let positionSub: Location.LocationSubscription | null = null;
    let headingSub: Location.LocationSubscription | null = null;
    let lastHeading: number | null = null;

    (async () => {
      try {
        const result = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (result.status !== 'granted') {
          setPermission('denied');
          return;
        }
        setPermission('granted');

        const pos = await Location.watchPositionAsync(
          {
            accuracy: highAccuracy ? Location.Accuracy.BestForNavigation : Location.Accuracy.High,
            timeInterval: highAccuracy ? 1000 : 2000,
            distanceInterval: highAccuracy ? 2 : 5,
          },
          (loc) => {
            const { latitude, longitude, accuracy, speed, heading } = loc.coords;
            setUserLocation({
              lat: latitude,
              lon: longitude,
              accuracyMeters: accuracy ?? undefined,
              speedMps: speed != null && speed >= 0 ? speed : undefined,
              headingDegrees: heading != null && heading >= 0 ? heading : undefined,
              timestamp: loc.timestamp,
            });
          }
        );
        if (cancelled) {
          pos.remove();
          return;
        }
        positionSub = pos;

        const head = await Location.watchHeadingAsync((h) => {
          const degrees = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
          // Throttle tiny compass jitter so the screen does not re-render continuously
          if (lastHeading === null || angleDiff(lastHeading, degrees) >= 3) {
            lastHeading = degrees;
            setUserHeading(degrees);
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
  }, [highAccuracy, setUserLocation, setUserHeading]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !webActive) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setPermission('granted');
        const { latitude, longitude, accuracy, speed, heading } = pos.coords;
        setUserLocation({
          lat: latitude,
          lon: longitude,
          accuracyMeters: accuracy ?? undefined,
          speedMps: speed != null && speed >= 0 ? speed : undefined,
          headingDegrees: heading != null && Number.isFinite(heading) ? heading : undefined,
          timestamp: pos.timestamp,
        });
      },
      () => setPermission('denied'),
      { enableHighAccuracy: highAccuracy, maximumAge: 2000, timeout: 20000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [webActive, highAccuracy, setUserLocation]);

  return {
    permission,
    /** Starts location tracking on Web (no-op on native where tracking auto-starts). */
    start: () => {
      if (Platform.OS === 'web' && (typeof navigator === 'undefined' || !navigator.geolocation)) {
        setPermission('denied');
        return;
      }
      setWebActive(true);
    },
  };
}
