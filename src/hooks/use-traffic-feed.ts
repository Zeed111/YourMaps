import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { TRAFFIC_CONFIG } from '@/constants/config';
import {
  buildTrafficTileUrl,
  deriveTrafficHealthUrl,
  isValidTrafficTileTemplate,
} from '@/services/map/trafficStyle';
import type { TrafficStatus } from '@/types/map';

type FeedHealth = 'connecting' | 'healthy' | 'offline' | 'rate_limited' | 'unconfigured';

interface FeedInternalState {
  health: FeedHealth;
  sessionKey: number;
}

export interface TrafficFeedState {
  status: TrafficStatus;
  /** Resolved vector tile URL template when healthy; `null` pauses MapLibre requests cleanly. */
  activeTileUrl: string | null;
  /** Increments only on recovery from offline/error or long background resume. */
  sessionKey: number;
  retry: () => void;
}

/**
 * Manages real-time traffic reachability without adding native dependencies:
 * - Zero network activity when `enabled === false` or no proxy URL is configured.
 * - Probes `<proxy-origin>/health` on activation, every 90s while active, on Web online/offline
 *   events, and when returning from background after > 90s.
 * - Keeps the MapLibre `<VectorSource>` mounted while healthy so MapLibre's native
 *   `Cache-Control: max-age=90` expiry timer refreshes visible tiles smoothly with zero flicker.
 */
export function useTrafficFeed(
  enabled: boolean,
  isZoomedIn: boolean,
  tileUrlTemplate: string = TRAFFIC_CONFIG.tileUrlTemplate
): TrafficFeedState {
  const validTemplate = isValidTrafficTileTemplate(tileUrlTemplate);
  const healthUrl = useMemo(
    () => (validTemplate ? deriveTrafficHealthUrl(tileUrlTemplate) : null),
    [validTemplate, tileUrlTemplate]
  );

  const [feedState, setFeedState] = useState<FeedInternalState>({
    health: 'connecting',
    sessionKey: 0,
  });

  const backgroundedAtRef = useRef<number | null>(null);
  const activeProbeRef = useRef<AbortController | null>(null);

  const runProbe = useCallback(
    async (bumpOnRecover: boolean) => {
      if (!enabled || !validTemplate || !healthUrl) {
        return;
      }

      if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false) {
        setFeedState((prev) => (prev.health === 'offline' ? prev : { ...prev, health: 'offline' }));
        return;
      }

      activeProbeRef.current?.abort();
      const controller = new AbortController();
      activeProbeRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), TRAFFIC_CONFIG.probeTimeoutMs);

      try {
        const res = await fetch(healthUrl, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        if (res.ok) {
          setFeedState((prev) => {
            const wasUnhealthy = prev.health === 'offline' || prev.health === 'rate_limited';
            const nextSession = bumpOnRecover || wasUnhealthy ? prev.sessionKey + 1 : prev.sessionKey;
            if (prev.health === 'healthy' && nextSession === prev.sessionKey) {
              return prev;
            }
            return { health: 'healthy', sessionKey: nextSession };
          });
        } else if (res.status === 503) {
          setFeedState((prev) =>
            prev.health === 'unconfigured' ? prev : { ...prev, health: 'unconfigured' }
          );
        } else if (res.status === 429) {
          setFeedState((prev) =>
            prev.health === 'rate_limited' ? prev : { ...prev, health: 'rate_limited' }
          );
        } else {
          setFeedState((prev) =>
            prev.health === 'offline' ? prev : { ...prev, health: 'offline' }
          );
        }
      } catch {
        if (!controller.signal.aborted) {
          setFeedState((prev) =>
            prev.health === 'offline' ? prev : { ...prev, health: 'offline' }
          );
        }
      } finally {
        clearTimeout(timeoutId);
      }
    },
    [enabled, validTemplate, healthUrl]
  );

  useEffect(() => {
    if (!enabled || !validTemplate || !healthUrl) {
      activeProbeRef.current?.abort();
      return;
    }

    // Defer initial probe to a microtask so state updates happen asynchronously in the probe.
    const initialHandle = setTimeout(() => {
      void runProbe(false);
    }, 0);

    const interval = setInterval(() => {
      void runProbe(false);
    }, TRAFFIC_CONFIG.refreshIntervalMs);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        backgroundedAtRef.current = Date.now();
      } else if (nextState === 'active') {
        const sleptMs = backgroundedAtRef.current ? Date.now() - backgroundedAtRef.current : 0;
        backgroundedAtRef.current = null;
        if (sleptMs >= TRAFFIC_CONFIG.refreshIntervalMs) {
          void runProbe(true);
        }
      }
    });

    let cleanupWebListeners: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const handleOnline = () => void runProbe(true);
      const handleOffline = () => {
        activeProbeRef.current?.abort();
        setFeedState((prev) => (prev.health === 'offline' ? prev : { ...prev, health: 'offline' }));
      };
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      cleanupWebListeners = () => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      };
    }

    return () => {
      clearTimeout(initialHandle);
      clearInterval(interval);
      appStateSub.remove();
      cleanupWebListeners?.();
      activeProbeRef.current?.abort();
    };
  }, [enabled, validTemplate, healthUrl, runProbe]);

  const status: TrafficStatus = useMemo(() => {
    if (!enabled) return 'disabled';
    if (!validTemplate || feedState.health === 'unconfigured') return 'unconfigured';
    if (feedState.health === 'offline') return 'offline';
    if (feedState.health === 'rate_limited') return 'rate_limited';
    if (feedState.health === 'connecting') return 'connecting';
    return isZoomedIn ? 'live' : 'zoom_in';
  }, [enabled, validTemplate, feedState.health, isZoomedIn]);

  const activeTileUrl = useMemo(() => {
    if (!enabled || !validTemplate || feedState.health !== 'healthy') {
      return null;
    }
    return buildTrafficTileUrl(tileUrlTemplate, feedState.sessionKey);
  }, [enabled, validTemplate, feedState.health, tileUrlTemplate, feedState.sessionKey]);

  const retry = useCallback(() => {
    void runProbe(true);
  }, [runProbe]);

  return {
    status,
    activeTileUrl,
    sessionKey: feedState.sessionKey,
    retry,
  };
}
