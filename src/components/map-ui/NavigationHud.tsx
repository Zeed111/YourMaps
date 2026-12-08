import { SymbolView } from 'expo-symbols';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeInUp, FadeOutDown, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  CameraMode,
  ComputedRoute,
  NavigationProgress,
  ResolvedMapTheme,
  VoiceLanguage,
} from '@/types/map';

import {
  formatDistance,
  formatDuration,
  formatEta,
  getManeuverIconName,
  getMapUiPalette,
} from './formatters';

export interface NavigationHudProps {
  theme: ResolvedMapTheme;
  route: ComputedRoute;
  progress: NavigationProgress;
  cameraMode: CameraMode;
  voiceEnabled: boolean;
  voiceLanguage: VoiceLanguage;
  onToggleVoice: () => void;
  onToggleVoiceLanguage: () => void;
  onToggle2D3D: () => void;
  onRecenter: () => void;
  onExitNavigation: () => void;
}

export function NavigationHud({
  theme,
  route,
  progress,
  cameraMode,
  voiceEnabled,
  voiceLanguage,
  onToggleVoice,
  onToggleVoiceLanguage,
  onToggle2D3D,
  onRecenter,
  onExitNavigation,
}: NavigationHudProps) {
  const insets = useSafeAreaInsets();
  const palette = getMapUiPalette(theme);

  const activeStep = route.steps[progress.activeStepIndex] ?? route.steps[0];
  const nextStep =
    progress.nextStepIndex != null ? (route.steps[progress.nextStepIndex] ?? null) : null;

  const speedKmh = Math.max(0, Math.round((progress.speedMps || 0) * 3.6));
  const roadLabel =
    activeStep?.streetNames && activeStep.streetNames.length > 0
      ? activeStep.streetNames[0]
      : activeStep?.instruction || 'Continue straight';

  const is3DChase = cameraMode === 'compass3d';

  return (
    <View style={styles.root} pointerEvents="box-none">
      {/* Top Maneuver Banner */}
      <Animated.View
        entering={FadeInUp.duration(220)}
        exiting={FadeOutUp.duration(180)}
        style={[styles.topWrap, { paddingTop: Math.max(insets.top, 12) + 4 }]}>
        <View style={[styles.bannerCard, { backgroundColor: palette.navBannerBg }]}>
          <View style={styles.bannerMain}>
            <View style={styles.maneuverIconBox}>
              <SymbolView
                name={getManeuverIconName(activeStep?.type ?? 8)}
                size={34}
                tintColor={palette.navBannerText}
              />
            </View>
            <View style={styles.bannerCopy}>
              <Text style={[styles.distancePrimary, { color: palette.navBannerText }]}>
                {progress.isRerouting
                  ? 'Rerouting...'
                  : formatDistance(progress.distanceToNextManeuverMeters)}
              </Text>
              <Text
                style={[styles.streetName, { color: palette.navBannerText }]}
                numberOfLines={2}>
                {roadLabel}
              </Text>
            </View>
          </View>

          {nextStep && !progress.isRerouting ? (
            <View style={[styles.nextStepBar, { backgroundColor: palette.navBannerNextBg }]}>
              <Text style={[styles.nextStepPrefix, { color: 'rgba(255,255,255,0.85)' }]}>
                Then
              </Text>
              <SymbolView
                name={getManeuverIconName(nextStep.type)}
                size={16}
                tintColor="#FFFFFF"
              />
              <Text style={styles.nextStepText} numberOfLines={1}>
                {nextStep.streetNames[0] || nextStep.instruction}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Right-side compact Voice + 2D/3D floating pills */}
        <View style={styles.navRightPills}>
          <Pressable
            onPress={onToggleVoice}
            accessibilityRole="button"
            accessibilityLabel={voiceEnabled ? 'Mute voice guidance' : 'Unmute voice guidance'}
            style={[
              styles.smallNavPill,
              {
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.border,
              },
            ]}>
            <SymbolView
              name={
                voiceEnabled
                  ? { ios: 'speaker.wave.2.fill', android: 'volume_up', web: 'volume_up' }
                  : { ios: 'speaker.slash.fill', android: 'volume_off', web: 'volume_off' }
              }
              size={19}
              tintColor={voiceEnabled ? palette.accent : palette.textSecondary}
            />
          </Pressable>

          <Pressable
            onPress={onToggleVoiceLanguage}
            accessibilityRole="button"
            accessibilityLabel={`Voice language: ${voiceLanguage === 'tl' ? 'Tagalog' : 'English'}`}
            style={[
              styles.smallNavPill,
              {
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.border,
              },
            ]}>
            <Text style={[styles.pillBoldText, { color: palette.text }]}>
              {voiceLanguage === 'tl' ? 'TL' : 'EN'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onToggle2D3D}
            accessibilityRole="button"
            accessibilityLabel={is3DChase ? 'Switch to 2D overview' : 'Switch to 3D chase camera'}
            style={[
              styles.smallNavPill,
              {
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.border,
              },
            ]}>
            <Text style={[styles.pillBoldText, { color: palette.accent }]}>
              {is3DChase ? '2D' : '3D'}
            </Text>
          </Pressable>
        </View>
      </Animated.View>

      {/* Bottom HUD Cluster */}
      <Animated.View
        entering={FadeInDown.duration(220)}
        exiting={FadeOutDown.duration(180)}
        pointerEvents="box-none"
        style={[styles.bottomWrap, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>
        {/* Floating Speedometer + Re-center Pill Row */}
        <View style={styles.hudFloatRow} pointerEvents="box-none">
          <View
            style={[
              styles.speedBadge,
              {
                backgroundColor: palette.surfaceElevated,
                borderColor: palette.border,
              },
            ]}>
            <Text style={[styles.speedValue, { color: palette.text }]}>{speedKmh}</Text>
            <Text style={[styles.speedUnit, { color: palette.textSecondary }]}>km/h</Text>
          </View>

          {cameraMode === 'free' ? (
            <Pressable
              onPress={onRecenter}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.recenterPill,
                { backgroundColor: palette.surfaceElevated, borderColor: palette.border },
                pressed && styles.pressed,
              ]}>
              <SymbolView
                name={{ ios: 'location.north.line.fill', android: 'navigation', web: 'navigation' }}
                size={16}
                tintColor={palette.accent}
              />
              <Text style={[styles.recenterText, { color: palette.accent }]}>Re-center</Text>
            </Pressable>
          ) : null}
        </View>

        {/* Bottom ETA / Remaining / Exit Bar */}
        <View
          style={[
            styles.bottomCard,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
            },
          ]}>
          <View style={styles.etaBlock}>
            <Text style={[styles.etaPrimary, { color: palette.success }]}>
              {formatDuration(progress.remainingDurationSeconds)}
            </Text>
            <Text style={[styles.etaSub, { color: palette.textSecondary }]}>
              {formatDistance(progress.remainingDistanceMeters)} · ETA{' '}
              {formatEta(progress.remainingDurationSeconds)}
            </Text>
          </View>

          <Pressable
            onPress={onExitNavigation}
            accessibilityRole="button"
            accessibilityLabel="Exit navigation"
            style={({ pressed }) => [
              styles.exitBtn,
              { backgroundColor: palette.danger },
              pressed && styles.pressed,
            ]}>
            <Text style={styles.exitBtnText}>Exit</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
    zIndex: 40,
  },
  topWrap: {
    paddingHorizontal: 12,
    gap: 10,
  },
  bannerCard: {
    borderRadius: 20,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.22,
        shadowRadius: 14,
      },
      android: {
        elevation: 10,
      },
      web: {
        boxShadow: '0px 6px 20px rgba(0,0,0,0.22)',
      },
    }),
  },
  bannerMain: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 14,
  },
  maneuverIconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerCopy: {
    flex: 1,
    gap: 2,
  },
  distancePrimary: {
    fontSize: 26,
    fontWeight: '900',
    letterSpacing: -0.4,
  },
  streetName: {
    fontSize: 16,
    fontWeight: '600',
  },
  nextStepBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 6,
  },
  nextStepPrefix: {
    fontSize: 12,
    fontWeight: '700',
  },
  nextStepText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  navRightPills: {
    alignSelf: 'flex-end',
    gap: 8,
  },
  smallNavPill: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      android: { elevation: 5 },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.14,
        shadowRadius: 8,
      },
      web: { boxShadow: '0px 3px 10px rgba(0,0,0,0.16)' },
    }),
  },
  pillBoldText: {
    fontSize: 13,
    fontWeight: '800',
  },
  bottomWrap: {
    paddingHorizontal: 12,
    gap: 10,
  },
  hudFloatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  speedBadge: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      android: { elevation: 6 },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.16,
        shadowRadius: 8,
      },
      web: { boxShadow: '0px 4px 14px rgba(0,0,0,0.18)' },
    }),
  },
  speedValue: {
    fontSize: 20,
    fontWeight: '900',
    lineHeight: 22,
  },
  speedUnit: {
    fontSize: 10,
    fontWeight: '700',
  },
  recenterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      android: { elevation: 6 },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.16,
        shadowRadius: 8,
      },
      web: { boxShadow: '0px 4px 14px rgba(0,0,0,0.18)' },
    }),
  },
  recenterText: {
    fontSize: 14,
    fontWeight: '800',
  },
  bottomCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 18,
    paddingVertical: 14,
    ...Platform.select({
      android: { elevation: 10 },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.14,
        shadowRadius: 12,
      },
      web: { boxShadow: '0px -4px 18px rgba(0,0,0,0.16)' },
    }),
  },
  etaBlock: {
    flex: 1,
    gap: 2,
  },
  etaPrimary: {
    fontSize: 22,
    fontWeight: '900',
  },
  etaSub: {
    fontSize: 13,
    fontWeight: '600',
  },
  exitBtn: {
    paddingHorizontal: 22,
    minHeight: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exitBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.78,
  },
});
