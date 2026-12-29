import { SymbolView } from 'expo-symbols';
import {
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  type SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';

import { TRAFFIC_COLORS } from '@/services/map/trafficStyle';
import type {
  CameraMode,
  MapThemePreference,
  ResolvedMapTheme,
  SheetMode,
  TrafficStatus,
} from '@/types/map';

import { FloatingSurface } from './FloatingSurface';
import { getMapUiPalette } from './formatters';

export interface MapControlsOverlayProps {
  theme: ResolvedMapTheme;
  themePreference: MapThemePreference;
  cameraMode: CameraMode;
  buildings3D: boolean;
  trafficEnabled: boolean;
  trafficStatus: TrafficStatus;
  bearing: number;
  sheetMode: SheetMode;
  sheetVisibleHeight: SharedValue<number>;
  onResetNorth: () => void;
  onToggle3D: () => void;
  onToggleTraffic: () => void;
  onRetryTraffic?: () => void;
  onCycleTheme: () => void;
  onPressRecenter: () => void;
}

export function MapControlsOverlay({
  theme,
  themePreference,
  cameraMode,
  buildings3D,
  trafficEnabled,
  trafficStatus,
  bearing,
  sheetMode,
  sheetVisibleHeight,
  onResetNorth,
  onToggle3D,
  onToggleTraffic,
  onRetryTraffic,
  onCycleTheme,
  onPressRecenter,
}: MapControlsOverlayProps) {
  const { height: windowHeight } = useWindowDimensions();
  const palette = getMapUiPalette(theme);

  const midThreshold = Math.round(windowHeight * 0.52);
  const fadeEnd = Math.round(windowHeight * 0.68);

  // Rides smoothly above the bottom sheet up to Mid detent and fades out cleanly toward Full
  const animatedControlsStyle = useAnimatedStyle(() => {
    'worklet';
    const visibleHeight = sheetVisibleHeight.get();
    const clampedLift = Math.min(visibleHeight, midThreshold);
    const opacity = interpolate(
      visibleHeight,
      [midThreshold, fadeEnd],
      [1, 0],
      Extrapolation.CLAMP
    );
    return {
      transform: [{ translateY: -(clampedLift + 14) }],
      opacity,
    };
  });

  if (sheetMode === 'navigating') {
    return null;
  }

  const showCompass = Math.abs(bearing) > 3;

  const themeIcon =
    themePreference === 'dark'
      ? ({ ios: 'moon.fill', android: 'dark_mode', web: 'dark_mode' } as const)
      : themePreference === 'light'
        ? ({ ios: 'sun.max.fill', android: 'light_mode', web: 'light_mode' } as const)
        : ({
            ios: 'circle.lefthalf.filled',
            android: 'brightness_auto',
            web: 'brightness_auto',
          } as const);

  const recenterIcon =
    cameraMode === 'compass3d'
      ? ({
          ios: 'location.north.line.fill',
          android: 'navigation',
          web: 'navigation',
        } as const)
      : cameraMode === 'follow'
        ? ({ ios: 'location.fill', android: 'my_location', web: 'my_location' } as const)
        : ({ ios: 'location', android: 'my_location', web: 'my_location' } as const);

  const trafficPalette = TRAFFIC_COLORS[theme];
  const showTrafficAttribution = trafficEnabled && trafficStatus === 'live';
  const trafficStatusMessage =
    trafficStatus === 'zoom_in'
      ? 'Zoom in for live traffic'
      : trafficStatus === 'connecting'
        ? 'Loading live traffic…'
        : trafficStatus === 'offline'
          ? 'Offline · Live traffic paused'
          : trafficStatus === 'rate_limited'
            ? 'Traffic busy · Retrying soon'
            : trafficStatus === 'unconfigured'
              ? 'Traffic proxy not configured'
              : null;

  const isTrafficRetryable =
    trafficStatus === 'offline' || trafficStatus === 'rate_limited';

  return (
    <View style={styles.root} pointerEvents="box-none">
      <Animated.View style={[styles.floatingRow, animatedControlsStyle]} pointerEvents="box-none">
        {/* Bottom-left traffic legend/status + subtle OSM / Protomaps attribution */}
        <View style={styles.leftStack} pointerEvents="box-none">
          {trafficEnabled && trafficStatus === 'live' ? (
            <FloatingSurface theme={theme} disableGlass style={styles.trafficLegendPill}>
              <View style={[styles.statusDot, { backgroundColor: trafficPalette.free }]} />
              <Text style={[styles.legendLabel, { color: palette.textSecondary }]}>Fast</Text>
              <View style={styles.legendBars}>
                <View style={[styles.legendBar, { backgroundColor: trafficPalette.free }]} />
                <View style={[styles.legendBar, { backgroundColor: trafficPalette.moderate }]} />
                <View style={[styles.legendBar, { backgroundColor: trafficPalette.heavy }]} />
                <View style={[styles.legendBar, { backgroundColor: trafficPalette.severe }]} />
              </View>
              <Text style={[styles.legendLabel, { color: palette.textSecondary }]}>Slow</Text>
            </FloatingSurface>
          ) : trafficEnabled && trafficStatusMessage ? (
            <Pressable
              disabled={!isTrafficRetryable || !onRetryTraffic}
              onPress={onRetryTraffic}
              accessibilityRole={isTrafficRetryable ? 'button' : 'text'}
              accessibilityLabel={trafficStatusMessage}
              style={({ pressed }) => [pressed && isTrafficRetryable && styles.pressed]}>
              <FloatingSurface theme={theme} disableGlass style={styles.trafficStatusPill}>
                <View
                  style={[
                    styles.statusDot,
                    {
                      backgroundColor:
                        trafficStatus === 'offline' || trafficStatus === 'rate_limited'
                          ? palette.warning
                          : palette.accent,
                    },
                  ]}
                />
                <Text style={[styles.trafficStatusText, { color: palette.text }]}>
                  {trafficStatusMessage}
                </Text>
              </FloatingSurface>
            </Pressable>
          ) : null}

          <View
            style={[
              styles.attributionPill,
              {
                backgroundColor:
                  theme === 'dark' ? 'rgba(24,26,31,0.72)' : 'rgba(255,255,255,0.78)',
              },
            ]}>
            <Text style={[styles.attributionText, { color: palette.textSecondary }]}>
              {showTrafficAttribution
                ? '© OSM · Protomaps · MapLibre · TomTom'
                : '© OSM · Protomaps · MapLibre'}
            </Text>
          </View>
        </View>

        {/* Right-side vertical FAB stack */}
        <View style={styles.fabStack}>
          {showCompass && (
            <Pressable
              onPress={onResetNorth}
              accessibilityRole="button"
              accessibilityLabel="Reset map north"
              style={({ pressed }) => [pressed && styles.pressed]}>
              <FloatingSurface theme={theme} disableGlass style={styles.fab}>
                <View style={{ transform: [{ rotate: `${-bearing}deg` }] }}>
                  <SymbolView
                    name={{ ios: 'safari.fill', android: 'explore', web: 'explore' }}
                    size={22}
                    tintColor={palette.danger}
                  />
                </View>
              </FloatingSurface>
            </Pressable>
          )}

          <Pressable
            onPress={onCycleTheme}
            accessibilityRole="button"
            accessibilityLabel={`Map theme: ${themePreference}`}
            style={({ pressed }) => [pressed && styles.pressed]}>
            <FloatingSurface theme={theme} disableGlass style={styles.fab}>
              <SymbolView name={themeIcon} size={20} tintColor={palette.text} />
            </FloatingSurface>
          </Pressable>

          <Pressable
            onPress={onToggleTraffic}
            accessibilityRole="button"
            accessibilityState={{ selected: trafficEnabled }}
            accessibilityLabel={trafficEnabled ? 'Hide live traffic' : 'Show live traffic'}
            style={({ pressed }) => [pressed && styles.pressed]}>
            <FloatingSurface
              theme={theme}
              disableGlass
              style={[
                styles.fab,
                trafficEnabled && {
                  backgroundColor: palette.accent,
                  borderColor: palette.accent,
                },
              ]}>
              <SymbolView
                name={{ ios: 'car.2.fill', android: 'traffic', web: 'traffic' }}
                size={20}
                tintColor={trafficEnabled ? palette.accentText : palette.text}
              />
            </FloatingSurface>
          </Pressable>

          <Pressable
            onPress={onToggle3D}
            accessibilityRole="button"
            accessibilityLabel={buildings3D ? 'Switch to 2D view' : 'Enable 3D buildings'}
            style={({ pressed }) => [pressed && styles.pressed]}>
            <FloatingSurface
              theme={theme}
              disableGlass
              style={[
                styles.fab,
                buildings3D && {
                  backgroundColor: palette.accent,
                  borderColor: palette.accent,
                },
              ]}>
              <Text
                style={[
                  styles.badgeText,
                  { color: buildings3D ? palette.accentText : palette.text },
                ]}>
                {buildings3D ? '3D' : '2D'}
              </Text>
            </FloatingSurface>
          </Pressable>

          <Pressable
            onPress={onPressRecenter}
            accessibilityRole="button"
            accessibilityLabel={`Recenter GPS (${cameraMode})`}
            style={({ pressed }) => [pressed && styles.pressed]}>
            <FloatingSurface
              theme={theme}
              disableGlass
              style={[
                styles.recenterFab,
                cameraMode !== 'free' && {
                  backgroundColor: palette.accent,
                  borderColor: palette.accent,
                },
              ]}>
              <SymbolView
                name={recenterIcon}
                size={22}
                tintColor={cameraMode !== 'free' ? palette.accentText : palette.accent}
              />
            </FloatingSurface>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    zIndex: 15,
  },
  floatingRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
  },
  leftStack: {
    alignItems: 'flex-start',
    gap: 6,
    maxWidth: '72%',
  },
  trafficLegendPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  trafficStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  legendBars: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  legendBar: {
    width: 14,
    height: 5,
    borderRadius: 2.5,
  },
  legendLabel: {
    fontSize: 10,
    fontWeight: '700',
  },
  trafficStatusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  attributionPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  attributionText: {
    fontSize: 10,
    fontWeight: '500',
  },
  fabStack: {
    alignItems: 'center',
    gap: 10,
  },
  fab: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recenterFab: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  pressed: {
    opacity: 0.78,
  },
});
