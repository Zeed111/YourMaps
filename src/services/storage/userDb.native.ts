import * as SQLite from 'expo-sqlite';
import { Storage } from 'expo-sqlite/kv-store';

import type { PlaceCategory, PlaceResult, RecentSearch, SavedPlace, UserPreferences } from '@/types/map';

import {
  DEFAULT_USER_PREFERENCES,
  KV_PREFERENCES_KEY,
  MAX_RECENT_SEARCHES,
  USER_DB_NAME,
} from './types';

interface SavedPlaceRow {
  id: string;
  name: string;
  subtitle: string;
  category: string;
  barangay: string | null;
  city: string | null;
  province: string | null;
  street: string | null;
  lat: number;
  lon: number;
  plus_code: string;
  list_id: string;
  note: string | null;
  saved_at: number;
}

interface RecentSearchRow {
  id: string;
  query: string;
  place_json: string | null;
  timestamp: number;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(USER_DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        CREATE TABLE IF NOT EXISTS saved_places (
          id TEXT PRIMARY KEY NOT NULL,
          name TEXT NOT NULL,
          subtitle TEXT NOT NULL DEFAULT '',
          category TEXT NOT NULL DEFAULT 'other',
          barangay TEXT,
          city TEXT,
          province TEXT,
          street TEXT,
          lat REAL NOT NULL,
          lon REAL NOT NULL,
          plus_code TEXT NOT NULL DEFAULT '',
          list_id TEXT NOT NULL DEFAULT 'favorites',
          note TEXT,
          saved_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_saved_places_list ON saved_places(list_id, saved_at DESC);

        CREATE TABLE IF NOT EXISTS recent_searches (
          id TEXT PRIMARY KEY NOT NULL,
          query TEXT NOT NULL,
          place_json TEXT,
          timestamp INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_recent_searches_ts ON recent_searches(timestamp DESC);
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function initUserDb(): Promise<void> {
  await getDb();
}

export async function getSavedPlaces(): Promise<SavedPlace[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<SavedPlaceRow>(
    'SELECT * FROM saved_places ORDER BY saved_at DESC'
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    subtitle: row.subtitle,
    category: (row.category || 'other') as PlaceCategory,
    barangay: row.barangay ?? undefined,
    city: row.city ?? undefined,
    province: row.province ?? undefined,
    street: row.street ?? undefined,
    lat: row.lat,
    lon: row.lon,
    plusCode: row.plus_code,
    listId: row.list_id,
    note: row.note ?? undefined,
    savedAt: row.saved_at,
  }));
}

export async function upsertSavedPlace(place: SavedPlace): Promise<SavedPlace[]> {
  const db = await getDb();
  // Ensure 'home' and 'work' remain singleton shortcuts when updated
  if (place.listId === 'home' || place.listId === 'work') {
    await db.runAsync('DELETE FROM saved_places WHERE list_id = ? AND id != ?', [
      place.listId,
      place.id,
    ]);
  }
  await db.runAsync(
    `INSERT INTO saved_places (
      id, name, subtitle, category, barangay, city, province, street,
      lat, lon, plus_code, list_id, note, saved_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      subtitle = excluded.subtitle,
      category = excluded.category,
      barangay = excluded.barangay,
      city = excluded.city,
      province = excluded.province,
      street = excluded.street,
      lat = excluded.lat,
      lon = excluded.lon,
      plus_code = excluded.plus_code,
      list_id = excluded.list_id,
      note = excluded.note,
      saved_at = excluded.saved_at`,
    [
      place.id,
      place.name,
      place.subtitle,
      place.category,
      place.barangay ?? null,
      place.city ?? null,
      place.province ?? null,
      place.street ?? null,
      place.lat,
      place.lon,
      place.plusCode,
      place.listId,
      place.note ?? null,
      place.savedAt,
    ]
  );
  return getSavedPlaces();
}

export async function deleteSavedPlace(id: string): Promise<SavedPlace[]> {
  const db = await getDb();
  await db.runAsync('DELETE FROM saved_places WHERE id = ?', [id]);
  return getSavedPlaces();
}

export async function getRecentSearches(): Promise<RecentSearch[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<RecentSearchRow>(
    'SELECT * FROM recent_searches ORDER BY timestamp DESC LIMIT ?',
    [MAX_RECENT_SEARCHES]
  );
  return rows.map((row) => {
    let place: PlaceResult | undefined;
    if (row.place_json) {
      try {
        place = JSON.parse(row.place_json) as PlaceResult;
      } catch {
        place = undefined;
      }
    }
    return {
      id: row.id,
      query: row.query,
      place,
      timestamp: row.timestamp,
    };
  });
}

export async function addRecentSearch(entry: RecentSearch): Promise<RecentSearch[]> {
  const db = await getDb();
  const normalizedQuery = entry.query.trim();
  if (!normalizedQuery) return getRecentSearches();

  // Deduplicate by matching query (case-insensitive) or identical place id
  await db.runAsync('DELETE FROM recent_searches WHERE LOWER(query) = LOWER(?)', [normalizedQuery]);
  await db.runAsync(
    'INSERT OR REPLACE INTO recent_searches (id, query, place_json, timestamp) VALUES (?, ?, ?, ?)',
    [entry.id, normalizedQuery, entry.place ? JSON.stringify(entry.place) : null, entry.timestamp]
  );
  // Trim beyond MAX_RECENT_SEARCHES
  await db.runAsync(
    `DELETE FROM recent_searches WHERE id NOT IN (
      SELECT id FROM recent_searches ORDER BY timestamp DESC LIMIT ?
    )`,
    [MAX_RECENT_SEARCHES]
  );
  return getRecentSearches();
}

export async function clearRecentSearches(): Promise<void> {
  const db = await getDb();
  await db.runAsync('DELETE FROM recent_searches');
}

export async function getPreferences(): Promise<UserPreferences> {
  try {
    const raw = await Storage.getItemAsync(KV_PREFERENCES_KEY);
    if (!raw) return { ...DEFAULT_USER_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return { ...DEFAULT_USER_PREFERENCES, ...parsed };
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}

export async function savePreferences(partial: Partial<UserPreferences>): Promise<UserPreferences> {
  const current = await getPreferences();
  const merged: UserPreferences = { ...current, ...partial };
  await Storage.setItemAsync(KV_PREFERENCES_KEY, JSON.stringify(merged));
  return merged;
}

export async function getKvItem(key: string): Promise<string | null> {
  return Storage.getItemAsync(key);
}

export async function setKvItem(key: string, value: string): Promise<void> {
  await Storage.setItemAsync(key, value);
}

export async function removeKvItem(key: string): Promise<void> {
  await Storage.removeItemAsync(key);
}
