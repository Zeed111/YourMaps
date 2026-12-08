import type { SymbolViewProps } from 'expo-symbols';

import type { ManeuverType, PlaceCategory, ResolvedMapTheme } from '@/types/map';

export type CrossPlatformSymbolName = Extract<SymbolViewProps['name'], { ios?: unknown }>;

export interface MapUiPalette {
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  text: string;
  textSecondary: string;
  border: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  success: string;
  successSoft: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  navBannerBg: string;
  navBannerNextBg: string;
  navBannerText: string;
}

export function getMapUiPalette(theme: ResolvedMapTheme): MapUiPalette {
  if (theme === 'dark') {
    return {
      surface: '#181A1F',
      surfaceElevated: '#22262E',
      surfaceMuted: '#2B303B',
      text: '#F8FAFC',
      textSecondary: '#9CA3AF',
      border: 'rgba(255,255,255,0.10)',
      accent: '#3B82F6',
      accentSoft: 'rgba(59,130,246,0.18)',
      accentText: '#FFFFFF',
      success: '#10B981',
      successSoft: 'rgba(16,185,129,0.18)',
      danger: '#EF4444',
      dangerSoft: 'rgba(239,68,68,0.18)',
      warning: '#F59E0B',
      warningSoft: 'rgba(245,158,11,0.18)',
      navBannerBg: '#065F46',
      navBannerNextBg: '#044E3A',
      navBannerText: '#FFFFFF',
    };
  }
  return {
    surface: '#FFFFFF',
    surfaceElevated: '#FFFFFF',
    surfaceMuted: '#F1F5F9',
    text: '#0F172A',
    textSecondary: '#475569',
    border: 'rgba(15,23,42,0.09)',
    accent: '#1A73E8',
    accentSoft: 'rgba(26,115,232,0.12)',
    accentText: '#FFFFFF',
    success: '#0D9488',
    successSoft: 'rgba(13,148,136,0.12)',
    danger: '#DC2626',
    dangerSoft: 'rgba(220,38,38,0.12)',
    warning: '#D97706',
    warningSoft: 'rgba(217,119,6,0.14)',
    navBannerBg: '#0F766E',
    navBannerNextBg: '#115E59',
    navBannerText: '#FFFFFF',
  };
}

export interface CategoryChipDef {
  id: PlaceCategory;
  label: string;
  icon: CrossPlatformSymbolName;
}

export const PH_QUICK_CATEGORIES: readonly CategoryChipDef[] = [
  {
    id: 'gas',
    label: 'Gas',
    icon: { ios: 'fuelpump.fill', android: 'local_gas_station', web: 'local_gas_station' },
  },
  {
    id: 'food',
    label: 'Food',
    icon: { ios: 'fork.knife', android: 'restaurant', web: 'restaurant' },
  },
  {
    id: 'hospital',
    label: 'Hospitals',
    icon: { ios: 'cross.case.fill', android: 'local_hospital', web: 'local_hospital' },
  },
  {
    id: 'pharmacy',
    label: 'Pharmacies',
    icon: { ios: 'pills.fill', android: 'local_pharmacy', web: 'local_pharmacy' },
  },
  {
    id: 'atm',
    label: 'ATMs',
    icon: { ios: 'banknote.fill', android: 'atm', web: 'atm' },
  },
  {
    id: 'convenience',
    label: 'Stores',
    icon: { ios: 'bag.fill', android: 'store', web: 'store' },
  },
  {
    id: 'parking',
    label: 'Parking',
    icon: { ios: 'p.circle.fill', android: 'local_parking', web: 'local_parking' },
  },
  {
    id: 'transit',
    label: 'Transit',
    icon: { ios: 'tram.fill', android: 'directions_transit', web: 'directions_transit' },
  },
] as const;

export function getCategoryIconName(category: PlaceCategory): CrossPlatformSymbolName {
  switch (category) {
    case 'gas':
      return { ios: 'fuelpump.fill', android: 'local_gas_station', web: 'local_gas_station' };
    case 'food':
      return { ios: 'fork.knife', android: 'restaurant', web: 'restaurant' };
    case 'hospital':
      return { ios: 'cross.case.fill', android: 'local_hospital', web: 'local_hospital' };
    case 'pharmacy':
      return { ios: 'pills.fill', android: 'local_pharmacy', web: 'local_pharmacy' };
    case 'atm':
      return { ios: 'banknote.fill', android: 'atm', web: 'atm' };
    case 'convenience':
      return { ios: 'bag.fill', android: 'store', web: 'store' };
    case 'parking':
      return { ios: 'p.circle.fill', android: 'local_parking', web: 'local_parking' };
    case 'transit':
      return { ios: 'tram.fill', android: 'directions_transit', web: 'directions_transit' };
    case 'mall':
      return { ios: 'bag.fill', android: 'shopping_bag', web: 'shopping_bag' };
    case 'lodging':
      return { ios: 'bed.double.fill', android: 'hotel', web: 'hotel' };
    case 'landmark':
    case 'other':
    default:
      return { ios: 'mappin.and.ellipse', android: 'place', web: 'place' };
  }
}

export function getCategoryLabel(category: PlaceCategory): string {
  switch (category) {
    case 'gas':
      return 'Gas Station';
    case 'food':
      return 'Food & Dining';
    case 'hospital':
      return 'Hospital';
    case 'pharmacy':
      return 'Pharmacy';
    case 'atm':
      return 'ATM / Bank';
    case 'convenience':
      return 'Convenience Store';
    case 'parking':
      return 'Parking';
    case 'transit':
      return 'Transit / Terminal';
    case 'mall':
      return 'Mall';
    case 'lodging':
      return 'Lodging';
    case 'landmark':
      return 'Landmark';
    default:
      return 'Place';
  }
}

export function formatDistance(meters?: number | null): string {
  if (meters == null || !Number.isFinite(meters) || meters < 0) return '';
  if (meters < 100) {
    return `${Math.max(5, Math.round(meters / 5) * 5)} m`;
  }
  if (meters < 1000) {
    return `${Math.round(meters / 10) * 10} m`;
  }
  const km = meters / 1000;
  if (km < 10) {
    return `${km.toFixed(1)} km`;
  }
  return `${Math.round(km)} km`;
}

export function formatDuration(seconds?: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '< 1 min';
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours} hr` : `${hours} hr ${mins} min`;
}

export function formatEta(remainingSeconds: number, nowMs: number = Date.now()): string {
  const arrival = new Date(nowMs + Math.max(0, remainingSeconds) * 1000);
  const hours24 = arrival.getHours();
  const minutes = arrival.getMinutes().toString().padStart(2, '0');
  const suffix = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  return `${hours12}:${minutes} ${suffix}`;
}

export function formatBytes(bytes?: number | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

/**
 * Maps Valhalla maneuver type codes (0..38) to verified cross-platform SF / Material Symbols.
 */
export function getManeuverIconName(type: ManeuverType): CrossPlatformSymbolName {
  switch (type) {
    // Destination / Arrival
    case 4:
    case 5:
    case 6:
      return { ios: 'flag.checkered', android: 'flag', web: 'flag' };
    // Slight right / keep right / exit right
    case 9:
    case 18:
    case 20:
    case 23:
      return { ios: 'arrow.turn.up.right', android: 'turn_slight_right', web: 'turn_slight_right' };
    // Right turn
    case 10:
      return { ios: 'arrow.turn.up.right', android: 'turn_right', web: 'turn_right' };
    // Sharp right
    case 11:
      return { ios: 'arrow.turn.up.right', android: 'turn_sharp_right', web: 'turn_sharp_right' };
    // U-turn
    case 12:
    case 13:
      return { ios: 'arrow.uturn.left', android: 'u_turn_left', web: 'u_turn_left' };
    // Sharp left
    case 14:
      return { ios: 'arrow.turn.up.left', android: 'turn_sharp_left', web: 'turn_sharp_left' };
    // Left turn
    case 15:
      return { ios: 'arrow.turn.up.left', android: 'turn_left', web: 'turn_left' };
    // Slight left / keep left / exit left
    case 16:
    case 19:
    case 21:
    case 24:
      return { ios: 'arrow.turn.up.left', android: 'turn_slight_left', web: 'turn_slight_left' };
    // Merge
    case 25:
    case 37:
    case 38:
      return { ios: 'arrow.merge', android: 'merge', web: 'merge' };
    // Roundabout
    case 26:
    case 27:
      return { ios: 'arrow.uturn.left', android: 'roundabout_right', web: 'roundabout_right' };
    // Ferry
    case 28:
    case 29:
      return { ios: 'ferry.fill', android: 'directions_boat', web: 'directions_boat' };
    // Start / Straight / Continue
    default:
      return { ios: 'arrow.up', android: 'straight', web: 'straight' };
  }
}
