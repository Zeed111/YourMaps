import { OpenLocationCode } from 'open-location-code';

const olc = new OpenLocationCode();

export interface DecodedPlusCode {
  lat: number;
  lon: number;
  south: number;
  west: number;
  north: number;
  east: number;
  codeLength: number;
}

/**
 * Encodes `(lat, lon)` into a 10-character Google Maps-compatible Plus Code
 * (Open Location Code, ~13.5m x 13.5m precision, 100% offline).
 */
export function encodePlusCode(lat: number, lon: number, codeLength = 10): string {
  try {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
    const clampedLat = Math.max(-90, Math.min(90, lat));
    const clampedLon = Math.max(-180, Math.min(180, lon));
    return olc.encode(clampedLat, clampedLon, codeLength);
  } catch {
    return '';
  }
}

/**
 * Checks whether a trimmed search string looks like a valid full or short Plus Code
 * (e.g. `7Q63H2XM+8Q` or `H2XM+8Q`).
 */
export function isPlusCode(query: string): boolean {
  const token = query.trim().split(/\s+/)[0]?.toUpperCase() ?? '';
  if (!token.includes('+')) return false;
  try {
    return olc.isValid(token);
  } catch {
    return false;
  }
}

/**
 * Decodes a full Plus Code (or recovers a short Plus Code using an optional reference coordinate,
 * defaulting to Metro Manila `[14.5547, 121.0244]`).
 */
export function decodePlusCode(
  code: string,
  refLat = 14.5547,
  refLon = 121.0244
): DecodedPlusCode | null {
  const token = code.trim().split(/\s+/)[0]?.toUpperCase() ?? '';
  if (!token) return null;
  try {
    if (!olc.isValid(token)) return null;
    const fullCode = olc.isShort(token) ? olc.recoverNearest(token, refLat, refLon) : token;
    if (!olc.isFull(fullCode)) return null;
    const area = olc.decode(fullCode);
    return {
      lat: area.latitudeCenter,
      lon: area.longitudeCenter,
      south: area.latitudeLo,
      west: area.longitudeLo,
      north: area.latitudeHi,
      east: area.longitudeHi,
      codeLength: area.codeLength,
    };
  } catch {
    return null;
  }
}
