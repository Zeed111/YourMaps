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

import type {
  CameraMode,
  MapThemePreference,
  ResolvedMapTheme,
  SheetMode,
} from '@/types/map';

import { FloatingSurface } from './FloatingSurface';
import { getMapUiPalette } from './formatters';

export interface MapControlsOverlayProps {
  theme: ResolvedMapTheme;
  themePreference: MapThemePreference;
  cameraMode: CameraMode;
  buildings3D: boolean;
  bearing: number;
  sheetMode: SheetMode;
  sheetVisibleHeight: SharedValue<number>;
  onResetNorth: () => void;
  onToggle3D: () => void;
  onCycleTheme: () => void;
  onPressRecenter: () => void;
}

export function MapControlsOverlay({
  theme,
  themePreference,
  cameraMode,
  buildings3D,
  bearing,
  sheetMode,
  sheetVisibleHeight,
  onResetNorth,
  onToggle3D,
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

  return (
    <View style={styles.root} pointerEvents="box-none">
      <Animated.View style={[styles.floatingRow, animatedControlsStyle]} pointerEvents="box-none">
        {/* Bottom-left subtle OSM / Protomaps attribution */}
        <View
          style={[
            styles.attributionPill,
            {
              backgroundColor:
                theme === 'dark' ? 'rgba(24,26,31,0.72)' : 'rgba(255,255,255,0.78)',
            },
          ]}>
          <Text style={[styles.attributionText, { color: palette.textSecondary }]}>
            © OSM · Protomaps · MapLibre
          </Text>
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
