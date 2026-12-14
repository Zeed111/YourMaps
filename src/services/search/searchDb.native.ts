import * as SQLite from 'expo-sqlite';
import type { BoundingBox, LngLat, PlaceCategory, PlaceResult } from '@/types/map';
import {
  reverseGeocodeBuiltin,
  searchBuiltinNearbyCategory,
  searchBuiltinPlaces,
} from './phBuiltinPlaces';
import { buildFts5Query, parseDirectGeoQuery } from './phQueryNormalizer';
import { encodePlusCode } from './plusCode';

interface PlaceRow {
  id: number;
  osm_id: string;
  name: string;
  alt_names: string;
  category: string;
  street: string;
  barangay: string;
  city: string;
  province: string;
  region: string;
  address_text: string;
  lat: number;
  lon: number;
  importance: number;
}

interface RoadRow {
  id: number;
  name: string;
  ref: string;
  highway: string;
  barangay: string;
  city: string;
  province: string;
  lat: number;
  lon: number;
}

interface BarangayRow {
  id: number;
  name: string;
  city: string;
  province: string;
  lat: number;
  lon: number;
}

const VALID_CATEGORIES = new Set<PlaceCategory>([
  'gas',
  'food',
  'hospital',
  'pharmacy',
  'atm',
  'convenience',
  'parking',
  'transit',
  'mall',
  'lodging',
  'landmark',
  'other',
]);

let searchDb: SQLite.SQLiteDatabase | null = null;
let loadedFilePath: string | null = null;

function splitFilePath(rawPath: string): { directory: string; filename: string } {
  const normalized = rawPath.replace(/^file:\/\//, '');
  const idx = normalized.lastIndexOf('/');
  if (idx === -1) {
    return { directory: '', filename: normalized };
  }
  return {
    directory: normalized.slice(0, idx),
    filename: normalized.slice(idx + 1),
  };
}

function toCategory(raw: string): PlaceCategory {
  if (VALID_CATEGORIES.has(raw as PlaceCategory)) {
    return raw as PlaceCategory;
  }
  return 'other';
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function rowToPlaceResult(row: PlaceRow, cameraCenter?: LngLat): PlaceResult {
  const subtitle =
    row.address_text ||
    [row.street, row.barangay ? `Brgy. ${row.barangay}` : '', row.city, row.province]
      .filter(Boolean)
      .join(', ');

  const distanceMeters = cameraCenter
    ? Math.round(haversineMeters(cameraCenter[1], cameraCenter[0], row.lat, row.lon))
    : undefined;

  return {
    id: `osm:${row.id}`,
    name: row.name,
    subtitle: subtitle || 'Philippines',
    category: toCategory(row.category),
    barangay: row.barangay || undefined,
    city: row.city || undefined,
    province: row.province || undefined,
    street: row.street || undefined,
    lat: row.lat,
    lon: row.lon,
    plusCode: encodePlusCode(row.lat, row.lon),
    distanceMeters,
  };
}

export function isFullSearchDbLoaded(): boolean {
  return searchDb !== null;
}

export async function openSearchDb(filePath: string): Promise<boolean> {
  if (searchDb && loadedFilePath === filePath) {
    return true;
  }

  await closeSearchDb();

  const { directory, filename } = splitFilePath(filePath);
  if (!filename) return false;

  try {
    const db = await SQLite.openDatabaseAsync(
      filename,
      { useNewConnection: true },
      directory || undefined
    );
    await db.execAsync('PRAGMA cache_size = -8000; PRAGMA query_only = ON;');
    // Quick sanity check that core FTS5 + places tables exist
    await db.getFirstAsync<{ ok: number }>('SELECT 1 AS ok FROM places LIMIT 1');
    searchDb = db;
    loadedFilePath = filePath;
    return true;
  } catch (err) {
    console.warn('[searchDb] Failed to open offline ph_search.sqlite, using built-in PH places:', err);
    searchDb = null;
    loadedFilePath = null;
    return false;
  }
}

export async function closeSearchDb(): Promise<void> {
  if (!searchDb) return;
  try {
    await searchDb.closeAsync();
  } catch {
    // ignore close errors
  } finally {
    searchDb = null;
    loadedFilePath = null;
  }
}

export async function searchPlaces(
  query: string,
  cameraCenter?: LngLat,
  limit = 25
): Promise<PlaceResult[]> {
  const refLat = cameraCenter ? cameraCenter[1] : 14.5547;
  const refLon = cameraCenter ? cameraCenter[0] : 121.0244;

  const direct = parseDirectGeoQuery(query, refLat, refLon);
  if (direct) {
    const rev = await reverseGeocode(direct.lat, direct.lon);
    return [
      {
        ...rev,
        id: `${direct.kind}:${direct.lat.toFixed(6)},${direct.lon.toFixed(6)}`,
        name: direct.kind === 'plus_code' ? `Plus Code ${direct.label}` : direct.label,
        isDroppedPin: true,
      },
    ];
  }

  if (!searchDb) {
    return searchBuiltinPlaces(query, cameraCenter, limit);
  }

  const ftsQuery = buildFts5Query(query);
  if (!ftsQuery) {
    return searchBuiltinPlaces('', cameraCenter, Math.min(limit, 15));
  }

  try {
    const fetchLimit = Math.min(limit * 3, 80);
    const rows = await searchDb.getAllAsync<PlaceRow & { rank: number }>(
      `
      SELECT p.id, p.osm_id, p.name, p.alt_names, p.category,
             p.street, p.barangay, p.city, p.province, p.region,
             p.address_text, p.lat, p.lon, p.importance,
             bm25(places_fts, 8.0, 4.0, 2.0, 1.0) AS rank
      FROM places_fts
      JOIN places p ON p.id = places_fts.rowid
      WHERE places_fts MATCH ?
      ORDER BY (bm25(places_fts, 8.0, 4.0, 2.0, 1.0) - (p.importance * 0.08)) ASC
      LIMIT ?
      `,
      ftsQuery,
      fetchLimit
    );

    const builtinMatches = searchBuiltinPlaces(query, cameraCenter, Math.min(limit, 10));

    if (rows.length === 0) {
      return builtinMatches;
    }

    const mapped = rows.map((row) => {
      const place = rowToPlaceResult(row, cameraCenter);
      const proximityBoost =
        place.distanceMeters !== undefined ? Math.max(0, 6 - place.distanceMeters / 15000) : 0;
      const combinedScore = -row.rank + row.importance * 0.08 + proximityBoost;
      return { place, combinedScore };
    });

    // Merge high-confidence built-in PH landmarks/mountains/provinces not yet indexed in ph_search.sqlite
    for (const bp of builtinMatches) {
      const duplicate = mapped.some(
        ({ place }) =>
          place.name.toLowerCase() === bp.name.toLowerCase() &&
          haversineMeters(place.lat, place.lon, bp.lat, bp.lon) < 500
      );
      if (!duplicate) {
        const lowerQ = query.trim().toLowerCase();
        const lowerName = bp.name.toLowerCase();
        const exactBonus = lowerName === lowerQ ? 18 : lowerName.includes(lowerQ) ? 11 : 7;
        mapped.push({ place: bp, combinedScore: exactBonus });
      }
    }

    mapped.sort((a, b) => b.combinedScore - a.combinedScore);
    return mapped.slice(0, limit).map((item) => item.place);
  } catch (err) {
    console.warn('[searchDb] FTS5 search failed, falling back to built-in places:', err);
    return searchBuiltinPlaces(query, cameraCenter, limit);
  }
}

export async function searchNearbyCategory(
  category: PlaceCategory,
  bounds: BoundingBox | undefined,
  center: LngLat,
  limit = 30
): Promise<PlaceResult[]> {
  if (!searchDb) {
    return searchBuiltinNearbyCategory(category, bounds, center, limit);
  }

  const [centerLon, centerLat] = center;
  const padDeg = 0.08; // ~9 km default search box if viewport bounds unavailable
  const minLon = bounds ? bounds[0] : centerLon - padDeg;
  const minLat = bounds ? bounds[1] : centerLat - padDeg;
  const maxLon = bounds ? bounds[2] : centerLon + padDeg;
  const maxLat = bounds ? bounds[3] : centerLat + padDeg;

  try {
    const rows = await searchDb.getAllAsync<PlaceRow>(
      `
      SELECT p.id, p.osm_id, p.name, p.alt_names, p.category,
             p.street, p.barangay, p.city, p.province, p.region,
             p.address_text, p.lat, p.lon, p.importance
      FROM places_rtree r
      JOIN places p ON p.id = r.id
      WHERE r.min_lat <= ? AND r.max_lat >= ?
        AND r.min_lon <= ? AND r.max_lon >= ?
        AND p.category = ?
      LIMIT ?
      `,
      maxLat,
      minLat,
      maxLon,
      minLon,
      category,
      limit * 3
    );

    if (rows.length === 0) {
      return searchBuiltinNearbyCategory(category, bounds, center, limit);
    }

    return rows
      .map((row) => rowToPlaceResult(row, center))
      .sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0))
      .slice(0, limit);
  } catch (err) {
    console.warn('[searchDb] R-Tree category search failed, falling back to built-in places:', err);
    return searchBuiltinNearbyCategory(category, bounds, center, limit);
  }
}

export async function reverseGeocode(lat: number, lon: number): Promise<PlaceResult> {
  const plusCode = encodePlusCode(lat, lon);
  if (!searchDb) {
    return reverseGeocodeBuiltin(lat, lon);
  }

  try {
    // 1. Check nearby POI within ~40m (0.0005 deg bbox)
    const poiDelta = 0.0005;
    const nearbyPois = await searchDb.getAllAsync<PlaceRow>(
      `
      SELECT p.id, p.osm_id, p.name, p.alt_names, p.category,
             p.street, p.barangay, p.city, p.province, p.region,
             p.address_text, p.lat, p.lon, p.importance
      FROM places_rtree r
      JOIN places p ON p.id = r.id
      WHERE r.min_lat <= ? AND r.max_lat >= ?
        AND r.min_lon <= ? AND r.max_lon >= ?
        AND p.category NOT IN ('place', 'street')
      LIMIT 20
      `,
      lat + poiDelta,
      lat - poiDelta,
      lon + poiDelta,
      lon - poiDelta
    );

    let closestPoi: { row: PlaceRow; dist: number } | null = null;
    for (const row of nearbyPois) {
      const dist = haversineMeters(lat, lon, row.lat, row.lon);
      if (dist <= 40 && (!closestPoi || dist < closestPoi.dist)) {
        closestPoi = { row, dist };
      }
    }

    // 2. Check nearest named road within ~100m (0.0012 deg bbox)
    const roadDelta = 0.0012;
    const nearbyRoads = await searchDb.getAllAsync<RoadRow>(
      `
      SELECT rd.id, rd.name, rd.ref, rd.highway, rd.barangay, rd.city, rd.province, rd.lat, rd.lon
      FROM roads_rtree r
      JOIN roads rd ON rd.id = r.id
      WHERE r.min_lat <= ? AND r.max_lat >= ?
        AND r.min_lon <= ? AND r.max_lon >= ?
      LIMIT 25
      `,
      lat + roadDelta,
      lat - roadDelta,
      lon + roadDelta,
      lon - roadDelta
    );

    let closestRoad: { row: RoadRow; dist: number } | null = null;
    for (const row of nearbyRoads) {
      const dist = haversineMeters(lat, lon, row.lat, row.lon);
      if (dist <= 100 && (!closestRoad || dist < closestRoad.dist)) {
        closestRoad = { row, dist };
      }
    }

    // 3. Lookup containing/nearest Barangay
    const brgyDelta = 0.015;
    const nearbyBarangays = await searchDb.getAllAsync<BarangayRow>(
      `
      SELECT b.id, b.name, b.city, b.province, b.lat, b.lon
      FROM barangays_rtree r
      JOIN barangays b ON b.id = r.id
      WHERE r.min_lat <= ? AND r.max_lat >= ?
        AND r.min_lon <= ? AND r.max_lon >= ?
      LIMIT 15
      `,
      lat + brgyDelta,
      lat - brgyDelta,
      lon + brgyDelta,
      lon - brgyDelta
    );

    let closestBrgy: BarangayRow | null = null;
    let bestBrgyDist = Infinity;
    for (const b of nearbyBarangays) {
      const d = haversineMeters(lat, lon, b.lat, b.lon);
      if (d < bestBrgyDist) {
        bestBrgyDist = d;
        closestBrgy = b;
      }
    }

    const barangay =
      closestPoi?.row.barangay || closestRoad?.row.barangay || closestBrgy?.name || undefined;
    const city =
      closestPoi?.row.city || closestRoad?.row.city || closestBrgy?.city || undefined;
    const province =
      closestPoi?.row.province || closestRoad?.row.province || closestBrgy?.province || undefined;

    if (closestPoi) {
      const p = rowToPlaceResult(closestPoi.row);
      return {
        ...p,
        lat,
        lon,
        plusCode,
        barangay: barangay ?? p.barangay,
        city: city ?? p.city,
        province: province ?? p.province,
        street: closestRoad?.row.name ?? p.street,
        isDroppedPin: true,
      };
    }

    const adminParts = [barangay ? `Brgy. ${barangay}` : undefined, city, province].filter(Boolean);

    if (closestRoad) {
      return {
        id: `pin:${lat.toFixed(6)},${lon.toFixed(6)}`,
        name: `Near ${closestRoad.row.name}`,
        subtitle: [...adminParts, plusCode].filter(Boolean).join(' · '),
        category: 'other',
        street: closestRoad.row.name,
        barangay,
        city,
        province,
        lat,
        lon,
        plusCode,
        isDroppedPin: true,
      };
    }

    if (adminParts.length > 0) {
      return {
        id: `pin:${lat.toFixed(6)},${lon.toFixed(6)}`,
        name: barangay ? `Brgy. ${barangay}` : (city ?? province ?? 'Dropped Pin'),
        subtitle: [...adminParts, plusCode].filter(Boolean).join(' · '),
        category: 'other',
        barangay,
        city,
        province,
        lat,
        lon,
        plusCode,
        isDroppedPin: true,
      };
    }

    return reverseGeocodeBuiltin(lat, lon);
  } catch (err) {
    console.warn('[searchDb] Reverse geocode SQLite query failed, falling back:', err);
    return reverseGeocodeBuiltin(lat, lon);
  }
}
