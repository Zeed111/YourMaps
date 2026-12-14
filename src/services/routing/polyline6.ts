import type { BoundingBox, LngLat } from '@/types/map';

const EARTH_RADIUS_M = 6371000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Decodes a Valhalla precision-6 encoded polyline string into GeoJSON `[lon, lat]` coordinates.
 */
export function decodePolyline6(encoded: string): LngLat[] {
  const coords: LngLat[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  const len = encoded.length;

  while (index < len) {
    let shift = 0;
    let result = 0;
    let byte = 0;

    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < len);

    const deltaLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += deltaLat;

    shift = 0;
    result = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < len);

    const deltaLon = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lon += deltaLon;

    coords.push([lon * 1e-6, lat * 1e-6]);
  }

  return coords;
}

/**
 * Great-circle Haversine distance in meters between two `[lon, lat]` coordinates.
 */
export function haversineMeters(a: LngLat, b: LngLat): number {
  const lat1 = a[1] * DEG_TO_RAD;
  const lat2 = b[1] * DEG_TO_RAD;
  const dLat = (b[1] - a[1]) * DEG_TO_RAD;
  const dLon = (b[0] - a[0]) * DEG_TO_RAD;

  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/**
 * Initial compass bearing in degrees `[0, 360)` from `a` to `b`.
 */
export function bearingDegrees(a: LngLat, b: LngLat): number {
  const lat1 = a[1] * DEG_TO_RAD;
  const lat2 = b[1] * DEG_TO_RAD;
  const dLon = (b[0] - a[0]) * DEG_TO_RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/**
 * Computes `[minLng, minLat, maxLng, maxLat]` bounding box of a coordinate array.
 */
export function computeBbox(coords: LngLat[]): BoundingBox {
  if (coords.length === 0) {
    return [120.9, 14.5, 121.1, 14.7];
  }
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;

  for (const [lng, lat] of coords) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  return [minLng, minLat, maxLng, maxLat];
}

const cumulativeDistancesCache = new WeakMap<readonly LngLat[], number[]>();

/**
 * Cumulative distances in meters at each vertex of a polyline (memoized by coordinate array identity).
 */
export function computeCumulativeDistances(coords: readonly LngLat[]): number[] {
  const cached = cumulativeDistancesCache.get(coords);
  if (cached) return cached;

  const cum: number[] = new Array(coords.length);
  if (coords.length > 0) {
    cum[0] = 0;
    for (let i = 1; i < coords.length; i++) {
      cum[i] = cum[i - 1] + haversineMeters(coords[i - 1], coords[i]);
    }
  }
  cumulativeDistancesCache.set(coords, cum);
  return cum;
}

export interface PolylineProjection {
  snappedCoord: LngLat;
  distanceFromRouteMeters: number;
  segmentIndex: number;
  distanceAlongRouteMeters: number;
  totalRouteMeters: number;
  remainingRouteMeters: number;
}

/**
 * Projects a GPS coordinate `[lon, lat]` onto the nearest segment of a route polyline
 * using local equirectangular tangent-plane math (fast and sub-meter accurate at road scales).
 */
export function projectPointToPolyline(
  point: LngLat,
  coords: readonly LngLat[],
  cumulativeDistances?: number[]
): PolylineProjection {
  if (coords.length === 0) {
    return {
      snappedCoord: point,
      distanceFromRouteMeters: Infinity,
      segmentIndex: 0,
      distanceAlongRouteMeters: 0,
      totalRouteMeters: 0,
      remainingRouteMeters: 0,
    };
  }

  if (coords.length === 1) {
    return {
      snappedCoord: coords[0],
      distanceFromRouteMeters: haversineMeters(point, coords[0]),
      segmentIndex: 0,
      distanceAlongRouteMeters: 0,
      totalRouteMeters: 0,
      remainingRouteMeters: 0,
    };
  }

  const cum = cumulativeDistances ?? computeCumulativeDistances(coords);
  const totalRouteMeters = cum[cum.length - 1] ?? 0;

  const [pLng, pLat] = point;
  const cosLat = Math.cos(pLat * DEG_TO_RAD);

  let bestDistMeters = Infinity;
  let bestSegmentIndex = 0;
  let bestSnapped: LngLat = coords[0];
  let bestAlongMeters = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];

    const ax = (a[0] - pLng) * cosLat;
    const ay = a[1] - pLat;
    const bx = (b[0] - pLng) * cosLat;
    const by = b[1] - pLat;

    const dx = bx - ax;
    const dy = by - ay;
    const segLenSq = dx * dx + dy * dy;

    let t = 0;
    if (segLenSq > 0) {
      t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / segLenSq));
    }

    const snapped: LngLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const dist = haversineMeters(point, snapped);

    if (dist < bestDistMeters) {
      bestDistMeters = dist;
      bestSegmentIndex = i;
      bestSnapped = snapped;
      const segLength = (cum[i + 1] ?? 0) - (cum[i] ?? 0);
      bestAlongMeters = (cum[i] ?? 0) + segLength * t;
    }
  }

  return {
    snappedCoord: bestSnapped,
    distanceFromRouteMeters: bestDistMeters,
    segmentIndex: bestSegmentIndex,
    distanceAlongRouteMeters: bestAlongMeters,
    totalRouteMeters,
    remainingRouteMeters: Math.max(0, totalRouteMeters - bestAlongMeters),
  };
}
