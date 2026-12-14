import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import type {
  ComputedRoute,
  PlaceResult,
  ResolvedMapTheme,
  RouteOptions,
  TravelMode,
} from '@/types/map';

import {
  type CrossPlatformSymbolName,
  formatDistance,
  formatDuration,
  getManeuverIconName,
  getMapUiPalette,
} from './formatters';

interface TravelModeDef {
  id: TravelMode;
  label: string;
  badge?: string;
  icon: CrossPlatformSymbolName;
}

const TRAVEL_MODES: readonly TravelModeDef[] = [
  {
    id: 'car',
    label: 'Car',
    icon: { ios: 'car.fill', android: 'directions_car', web: 'directions_car' },
  },
  {
    id: 'moto_small',
    label: 'Moto <400cc',
    badge: 'No Expressways',
    icon: { ios: 'scooter', android: 'two_wheeler', web: 'two_wheeler' },
  },
  {
    id: 'moto_big',
    label: 'Big Bike',
    icon: { ios: 'motorcycle.fill', android: 'two_wheeler', web: 'two_wheeler' },
  },
  {
    id: 'walk',
    label: 'Walk',
    icon: { ios: 'figure.walk', android: 'directions_walk', web: 'directions_walk' },
  },
  {
    id: 'bike',
    label: 'Bike',
    icon: { ios: 'bicycle', android: 'directions_bike', web: 'directions_bike' },
  },
] as const;

export interface RoutePreviewSheetProps {
  theme: ResolvedMapTheme;
  origin: PlaceResult | null;
  destination: PlaceResult | null;
  routeOptions: RouteOptions;
  routes: ComputedRoute[];
  activeRouteIndex: number;
  isLoading: boolean;
  routeError?: {
    reason: 'web_unsupported' | 'pack_not_installed' | 'no_route' | 'error';
    message: string;
    straightLineMeters?: number;
  } | null;
  onSwapEndpoints: () => void;
  onChangeTravelMode: (mode: TravelMode) => void;
  onToggleAvoidTolls: () => void;
  onToggleAvoidFerries: () => void;
  onSelectRouteIndex: (index: number) => void;
  onStartNavigation: () => void;
  onPressDownloadPacks: () => void;
  onClose: () => void;
}

export function RoutePreviewSheet({
  theme,
  origin,
  destination,
  routeOptions,
  routes,
  activeRouteIndex,
  isLoading,
  routeError,
  onSwapEndpoints,
  onChangeTravelMode,
  onToggleAvoidTolls,
  onToggleAvoidFerries,
  onSelectRouteIndex,
  onStartNavigation,
  onPressDownloadPacks,
  onClose,
}: RoutePreviewSheetProps) {
  const palette = getMapUiPalette(theme);
  const [showSteps, setShowSteps] = useState(false);

  const activeRoute = routes[activeRouteIndex] ?? null;
  const isSmallMoto = routeOptions.mode === 'moto_small';
  const isMotorized =
    routeOptions.mode === 'car' ||
    routeOptions.mode === 'moto_small' ||
    routeOptions.mode === 'moto_big';

  return (
    <View style={styles.container}>
      {/* Top Endpoints Header */}
      <View style={styles.topRow}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Back to map"
          style={[styles.iconCircle, { backgroundColor: palette.surfaceMuted }]}>
          <SymbolView
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            size={18}
            tintColor={palette.text}
          />
        </Pressable>

        <View style={[styles.endpointsCard, { backgroundColor: palette.surfaceMuted }]}>
          <View style={styles.endpointLine}>
            <View style={[styles.originDot, { backgroundColor: palette.accent }]} />
            <Text style={[styles.endpointText, { color: palette.text }]} numberOfLines={1}>
              {origin ? origin.name : 'Your location'}
            </Text>
          </View>
          <View style={[styles.endpointDivider, { backgroundColor: palette.border }]} />
          <View style={styles.endpointLine}>
            <View style={[styles.destDot, { backgroundColor: palette.danger }]} />
            <Text style={[styles.endpointText, { color: palette.text }]} numberOfLines={1}>
              {destination ? destination.name : 'Choose destination'}
            </Text>
          </View>
        </View>

        <Pressable
          onPress={onSwapEndpoints}
          accessibilityRole="button"
          accessibilityLabel="Swap origin and destination"
          style={[styles.iconCircle, { backgroundColor: palette.surfaceMuted }]}>
          <SymbolView
            name={{ ios: 'arrow.up.arrow.down', android: 'swap_vert', web: 'swap_vert' }}
            size={18}
            tintColor={palette.text}
          />
        </Pressable>
      </View>

      {/* Travel Mode Selector */}
      <ScrollView
        horizontal
        nestedScrollEnabled
        directionalLockEnabled
        showsHorizontalScrollIndicator={false}
        style={styles.modeScroll}
        contentContainerStyle={styles.modeRow}>
        {TRAVEL_MODES.map((m) => {
          const selected = routeOptions.mode === m.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => onChangeTravelMode(m.id)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={({ pressed }) => [
                styles.modePill,
                {
                  backgroundColor: selected ? palette.accent : palette.surfaceMuted,
                },
                pressed && styles.pressed,
              ]}>
              <SymbolView
                name={m.icon}
                size={16}
                tintColor={selected ? palette.accentText : palette.text}
              />
              <View>
                <Text
                  style={[
                    styles.modeLabel,
                    { color: selected ? palette.accentText : palette.text },
                  ]}>
                  {m.label}
                </Text>
                {m.badge ? (
                  <Text
                    style={[
                      styles.modeMicroBadge,
                      {
                        color: selected ? 'rgba(255,255,255,0.88)' : palette.warning,
                      },
                    ]}>
                    {m.badge}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Avoid Tolls / Ferries Toggles */}
      <View style={styles.togglesRow}>
        {isMotorized && (
          <Pressable
            onPress={() => {
              if (!isSmallMoto) onToggleAvoidTolls();
            }}
            accessibilityRole="switch"
            accessibilityState={{
              checked: isSmallMoto || routeOptions.avoidTolls,
              disabled: isSmallMoto,
            }}
            style={[
              styles.toggleChip,
              {
                backgroundColor:
                  isSmallMoto || routeOptions.avoidTolls
                    ? palette.accentSoft
                    : palette.surfaceMuted,
                borderColor:
                  isSmallMoto || routeOptions.avoidTolls ? palette.accent : 'transparent',
              },
            ]}>
            <Text
              style={[
                styles.toggleText,
                {
                  color:
                    isSmallMoto || routeOptions.avoidTolls ? palette.accent : palette.textSecondary,
                },
              ]}>
              {isSmallMoto ? 'Avoid Tolls (PH <400cc Law)' : 'Avoid Tolls'}
            </Text>
          </Pressable>
        )}

        <Pressable
          onPress={onToggleAvoidFerries}
          accessibilityRole="switch"
          accessibilityState={{ checked: routeOptions.avoidFerries }}
          style={[
            styles.toggleChip,
            {
              backgroundColor: routeOptions.avoidFerries
                ? palette.accentSoft
                : palette.surfaceMuted,
              borderColor: routeOptions.avoidFerries ? palette.accent : 'transparent',
            },
          ]}>
          <Text
            style={[
              styles.toggleText,
              {
                color: routeOptions.avoidFerries ? palette.accent : palette.textSecondary,
              },
            ]}>
            Avoid Ferries / RORO
          </Text>
        </Pressable>
      </View>

      {/* Route Loading / Error / Cards */}
      {isLoading ? (
        <View style={[styles.statusCard, { backgroundColor: palette.surfaceMuted }]}>
          <ActivityIndicator color={palette.accent} />
          <Text style={[styles.statusTitle, { color: palette.text }]}>
            Calculating offline route...
          </Text>
        </View>
      ) : routeError ? (
        <View style={[styles.statusCard, { backgroundColor: palette.surfaceMuted }]}>
          <SymbolView
            name={{ ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' }}
            size={22}
            tintColor={palette.warning}
          />
          <Text style={[styles.statusTitle, { color: palette.text }]}>{routeError.message}</Text>
          {routeError.straightLineMeters != null && (
            <Text style={[styles.statusSub, { color: palette.textSecondary }]}>
              Straight-line distance: {formatDistance(routeError.straightLineMeters)}
            </Text>
          )}
          {routeError.reason === 'pack_not_installed' && (
            <Pressable
              onPress={onPressDownloadPacks}
              style={[styles.inlineCta, { backgroundColor: palette.accent }]}>
              <Text style={[styles.inlineCtaText, { color: palette.accentText }]}>
                Download Offline Routing Pack
              </Text>
            </Pressable>
          )}
        </View>
      ) : routes.length > 0 ? (
        <>
          {/* Alternative Route Cards */}
          <View style={styles.routesList}>
            {routes.map((rt, idx) => {
              const isSelected = idx === activeRouteIndex;
              return (
                <Pressable
                  key={rt.id}
                  onPress={() => onSelectRouteIndex(idx)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  style={({ pressed }) => [
                    styles.routeCard,
                    {
                      backgroundColor: isSelected ? palette.accentSoft : palette.surfaceMuted,
                      borderColor: isSelected ? palette.accent : palette.border,
                    },
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.routeCardLeft}>
                    <Text
                      style={[
                        styles.routeDuration,
                        { color: isSelected ? palette.accent : palette.text },
                      ]}>
                      {formatDuration(rt.summary.durationSeconds)}
                    </Text>
                    <Text style={[styles.routeDistance, { color: palette.textSecondary }]}>
                      {formatDistance(rt.summary.distanceMeters)}
                      {idx === 0 ? ' · Fastest' : ` · Alternate ${idx}`}
                    </Text>
                  </View>
                  <View style={styles.routeBadges}>
                    {rt.summary.hasToll && (
                      <View style={[styles.flagPill, { backgroundColor: palette.warningSoft }]}>
                        <Text style={[styles.flagText, { color: palette.warning }]}>Toll</Text>
                      </View>
                    )}
                    {rt.summary.hasFerry && (
                      <View style={[styles.flagPill, { backgroundColor: palette.accentSoft }]}>
                        <Text style={[styles.flagText, { color: palette.accent }]}>Ferry</Text>
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>

          {/* Start Navigation + Steps Toggle */}
          <View style={styles.ctaRow}>
            <Pressable
              onPress={onStartNavigation}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.startBtn,
                { backgroundColor: palette.accent },
                pressed && styles.pressed,
              ]}>
              <SymbolView
                name={{ ios: 'location.north.line.fill', android: 'navigation', web: 'navigation' }}
                size={18}
                tintColor={palette.accentText}
              />
              <Text style={[styles.startBtnText, { color: palette.accentText }]}>
                Start Navigation
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setShowSteps((v) => !v)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.stepsToggleBtn,
                { backgroundColor: palette.surfaceMuted },
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.stepsToggleText, { color: palette.text }]}>
                {showSteps ? 'Hide Steps' : `Steps (${activeRoute?.steps.length ?? 0})`}
              </Text>
            </Pressable>
          </View>

          {/* Expandable Turn-by-Turn Steps Preview */}
          {showSteps && activeRoute ? (
            <View style={[styles.stepsBox, { borderColor: palette.border }]}>
              {activeRoute.steps.map((step) => (
                <View
                  key={step.index}
                  style={[styles.stepRow, { borderBottomColor: palette.border }]}>
                  <SymbolView
                    name={getManeuverIconName(step.type)}
                    size={18}
                    tintColor={palette.accent}
                  />
                  <View style={styles.stepCopy}>
                    <Text style={[styles.stepInstruction, { color: palette.text }]}>
                      {step.instruction}
                    </Text>
                    <Text style={[styles.stepMeta, { color: palette.textSecondary }]}>
                      {formatDistance(step.lengthMeters)} · {formatDuration(step.durationSeconds)}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  endpointsCard: {
    flex: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 6,
  },
  endpointLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  originDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  destDot: {
    width: 9,
    height: 9,
    borderRadius: 2,
  },
  endpointText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  endpointDivider: {
    height: StyleSheet.hairlineWidth,
  },
  modeScroll: {
    flexGrow: 0,
  },
  modeRow: {
    gap: 8,
    paddingVertical: 2,
    paddingRight: 4,
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    minHeight: 42,
  },
  modeLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  modeMicroBadge: {
    fontSize: 10,
    fontWeight: '700',
  },
  togglesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  toggleChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '600',
  },
  statusCard: {
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    gap: 8,
  },
  statusTitle: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  statusSub: {
    fontSize: 13,
  },
  inlineCta: {
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
  },
  inlineCtaText: {
    fontSize: 13,
    fontWeight: '700',
  },
  routesList: {
    gap: 8,
  },
  routeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  routeCardLeft: {
    gap: 2,
  },
  routeDuration: {
    fontSize: 18,
    fontWeight: '800',
  },
  routeDistance: {
    fontSize: 13,
    fontWeight: '500',
  },
  routeBadges: {
    flexDirection: 'row',
    gap: 6,
  },
  flagPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  flagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  ctaRow: {
    flexDirection: 'row',
    gap: 8,
  },
  startBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    borderRadius: 26,
    paddingHorizontal: 18,
  },
  startBtnText: {
    fontSize: 16,
    fontWeight: '800',
  },
  stepsToggleBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    borderRadius: 26,
    paddingHorizontal: 12,
  },
  stepsToggleText: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepsBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 4,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  stepCopy: {
    flex: 1,
    gap: 2,
  },
  stepInstruction: {
    fontSize: 14,
    fontWeight: '600',
  },
  stepMeta: {
    fontSize: 12,
  },
  pressed: {
    opacity: 0.75,
  },
});
