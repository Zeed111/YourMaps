import type { UserPreferences } from '@/types/map';

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  themePreference: 'auto',
  buildings3D: false,
  trafficEnabled: false,
  voiceEnabled: true,
  voiceLanguage: 'en',
  defaultTravelMode: 'car',
  avoidTolls: false,
  avoidFerries: false,
};

export const USER_DB_NAME = 'yourmaps_user.sqlite';
export const MAX_RECENT_SEARCHES = 30;
export const KV_PREFERENCES_KEY = 'yourmaps:preferences';
export const KV_PACK_STATE_KEY = 'yourmaps:pack_meta';
export const KV_PACK_PAUSE_KEY = 'yourmaps:pack_pause_state';
