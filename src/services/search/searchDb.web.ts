import type { BoundingBox, LngLat, PlaceCategory, PlaceResult } from '@/types/map';
import {
  reverseGeocodeBuiltin,
  searchBuiltinNearbyCategory,
  searchBuiltinPlaces,
} from './phBuiltinPlaces';

/**
 * Web offline search implementation backed by the curated Philippines dataset
 * (`phBuiltinPlaces.ts`) with full PH alias normalization, category filtering,
 * coordinate/Plus Code lookup, and offline reverse geocoding.
 */

export function isFullSearchDbLoaded(): boolean {
  return false;
}

export async function openSearchDb(_filePath: string): Promise<boolean> {
  return false;
}

export async function closeSearchDb(): Promise<void> {
  // No-op on web
}

export async function searchPlaces(
  query: string,
  cameraCenter?: LngLat,
  limit = 25
): Promise<PlaceResult[]> {
  return searchBuiltinPlaces(query, cameraCenter, limit);
}

export async function searchNearbyCategory(
  category: PlaceCategory,
  bounds: BoundingBox | undefined,
  center: LngLat,
  limit = 30
): Promise<PlaceResult[]> {
  return searchBuiltinNearbyCategory(category, bounds, center, limit);
}

export async function reverseGeocode(lat: number, lon: number): Promise<PlaceResult> {
  return reverseGeocodeBuiltin(lat, lon);
}
