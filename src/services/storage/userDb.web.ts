import type { RecentSearch, SavedPlace, UserPreferences } from '@/types/map';

import {
  DEFAULT_USER_PREFERENCES,
  KV_PREFERENCES_KEY,
  MAX_RECENT_SEARCHES,
} from './types';

const LS_SAVED_PLACES_KEY = 'yourmaps:saved_places';
const LS_RECENT_SEARCHES_KEY = 'yourmaps:recent_searches';

function safeGet(key: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore private-browsing / quota errors on web
  }
}

function safeRemove(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

export async function initUserDb(): Promise<void> {
  // No initialization needed for localStorage
}

export async function getSavedPlaces(): Promise<SavedPlace[]> {
  const raw = safeGet(LS_SAVED_PLACES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as SavedPlace[];
    return Array.isArray(parsed) ? parsed.sort((a, b) => b.savedAt - a.savedAt) : [];
  } catch {
    return [];
  }
}

export async function upsertSavedPlace(place: SavedPlace): Promise<SavedPlace[]> {
  const current = await getSavedPlaces();
  const filtered = current.filter((item) => {
    if (item.id === place.id) return false;
    if ((place.listId === 'home' || place.listId === 'work') && item.listId === place.listId) {
      return false;
    }
    return true;
  });
  const next = [place, ...filtered].sort((a, b) => b.savedAt - a.savedAt);
  safeSet(LS_SAVED_PLACES_KEY, JSON.stringify(next));
  return next;
}

export async function deleteSavedPlace(id: string): Promise<SavedPlace[]> {
  const current = await getSavedPlaces();
  const next = current.filter((item) => item.id !== id);
  safeSet(LS_SAVED_PLACES_KEY, JSON.stringify(next));
  return next;
}

export async function getRecentSearches(): Promise<RecentSearch[]> {
  const raw = safeGet(LS_RECENT_SEARCHES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as RecentSearch[];
    return Array.isArray(parsed)
      ? parsed.sort((a, b) => b.timestamp - a.timestamp).slice(0, MAX_RECENT_SEARCHES)
      : [];
  } catch {
    return [];
  }
}

export async function addRecentSearch(entry: RecentSearch): Promise<RecentSearch[]> {
  const normalizedQuery = entry.query.trim();
  if (!normalizedQuery) return getRecentSearches();

  const current = await getRecentSearches();
  const lower = normalizedQuery.toLowerCase();
  const filtered = current.filter((item) => item.query.trim().toLowerCase() !== lower);
  const next = [{ ...entry, query: normalizedQuery }, ...filtered].slice(0, MAX_RECENT_SEARCHES);
  safeSet(LS_RECENT_SEARCHES_KEY, JSON.stringify(next));
  return next;
}

export async function clearRecentSearches(): Promise<void> {
  safeRemove(LS_RECENT_SEARCHES_KEY);
}

export async function getPreferences(): Promise<UserPreferences> {
  const raw = safeGet(KV_PREFERENCES_KEY);
  if (!raw) return { ...DEFAULT_USER_PREFERENCES };
  try {
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return { ...DEFAULT_USER_PREFERENCES, ...parsed };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export async function savePreferences(partial: Partial<UserPreferences>): Promise<UserPreferences> {
  const current = await getPreferences();
  const merged: UserPreferences = { ...current, ...partial };
  safeSet(KV_PREFERENCES_KEY, JSON.stringify(merged));
  return merged;
}

export async function getKvItem(key: string): Promise<string | null> {
  return safeGet(key);
}

export async function setKvItem(key: string, value: string): Promise<void> {
  safeSet(key, value);
}

export async function removeKvItem(key: string): Promise<void> {
  safeRemove(key);
}
