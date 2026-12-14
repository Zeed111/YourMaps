import { haversineMeters } from '@/services/routing/polyline6';
import type { CameraMode, UserLocation } from '@/types/map';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function normalizeAngle(degrees: number): number {
  const mod = degrees % 360;
  return mod < 0 ? mod + 360 : mod;
}

export function angleDiffDegrees(a: number, b: number): number {
  const d = Math.abs(normalizeAngle(a) - normalizeAngle(b));
  return d > 180 ? 360 - d : d;
}

export interface HeadingSample {
  rawHeadingDeg: number | null | undefined;
  accuracyLevel?: number | null;
  speedMps?: number | null;
  gpsCourseDeg?: number | null;
  cameraMode: CameraMode;
  nowMs: number;
}

/**
 * Circular low-pass + hysteresis filter for compass headings.
 * - Averages on the unit circle `(cos, sin)` so `359° <-> 1°` never flips through `180°`.
 * - Suppresses hand/mount micro-shakes via adaptive EMA gain + angular deadband.
 * - Prefers GPS travel course when moving (`>= 1.8 m/s`) so vehicle vibration cannot whip the map.
 */
export class CircularHeadingFilter {
  private cosSum = 0;
  private sinSum = 0;
  private hasVector = false;
  private lastEmittedDeg: number | null = null;
  private lastEmittedMs = 0;

  reset(): void {
    this.cosSum = 0;
    this.sinSum = 0;
    this.hasVector = false;
    this.lastEmittedDeg = null;
    this.lastEmittedMs = 0;
  }

  update(sample: HeadingSample): number | null {
    const isCruising =
      sample.speedMps != null &&
      Number.isFinite(sample.speedMps) &&
      sample.speedMps >= 1.8 &&
      sample.gpsCourseDeg != null &&
      Number.isFinite(sample.gpsCourseDeg) &&
      sample.gpsCourseDeg >= 0;

    const candidateDeg = isCruising ? sample.gpsCourseDeg : sample.rawHeadingDeg;
    if (candidateDeg == null || !Number.isFinite(candidateDeg) || candidateDeg < 0) {
      return null;
    }

    // Ignore uncalibrated compass spikes once we already have a lock
    if (!isCruising && sample.accuracyLevel === 0 && this.hasVector) {
      return null;
    }

    const targetDeg = normalizeAngle(candidateDeg);
    const targetRad = targetDeg * DEG_TO_RAD;
    const targetCos = Math.cos(targetRad);
    const targetSin = Math.sin(targetRad);

    if (!this.hasVector) {
      this.cosSum = targetCos;
      this.sinSum = targetSin;
      this.hasVector = true;
      const rounded = Math.round(targetDeg * 10) / 10;
      this.lastEmittedDeg = rounded;
      this.lastEmittedMs = sample.nowMs;
      return rounded;
    }

    const currentDeg = normalizeAngle(Math.atan2(this.sinSum, this.cosSum) * RAD_TO_DEG);
    const delta = angleDiffDegrees(currentDeg, targetDeg);

    let alpha: number;
    if (isCruising) {
      alpha = delta >= 35 ? 0.55 : 0.32;
    } else {
      alpha = delta < 15 ? 0.14 : delta < 40 ? 0.28 : 0.48;
      if (sample.accuracyLevel != null && sample.accuracyLevel <= 1) {
        alpha *= 0.55;
      }
    }

    const nextCos = this.cosSum * (1 - alpha) + targetCos * alpha;
    const nextSin = this.sinSum * (1 - alpha) + targetSin * alpha;
    const mag = Math.hypot(nextCos, nextSin) || 1;
    this.cosSum = nextCos / mag;
    this.sinSum = nextSin / mag;

    const smoothedDeg = normalizeAngle(Math.atan2(this.sinSum, this.cosSum) * RAD_TO_DEG);
    const activeTracking = sample.cameraMode === 'follow' || sample.cameraMode === 'compass3d';
    const deadband = activeTracking ? 6.5 : 12;
    const minIntervalMs = activeTracking ? 160 : 450;

    if (sample.nowMs - this.lastEmittedMs < minIntervalMs) {
      return null;
    }

    if (
      this.lastEmittedDeg !== null &&
      angleDiffDegrees(this.lastEmittedDeg, smoothedDeg) < deadband
    ) {
      return null;
    }

    const rounded = Math.round(smoothedDeg * 10) / 10;
    this.lastEmittedDeg = rounded;
    this.lastEmittedMs = sample.nowMs;
    return rounded;
  }
}

/**
 * Filters coarse GNSS accuracy spikes and sub-2.2m stationary jitter.
 */
export class PositionFilter {
  private lastAccepted: UserLocation | null = null;
  private lastGoodFixMs = 0;

  reset(): void {
    this.lastAccepted = null;
    this.lastGoodFixMs = 0;
  }

  accept(next: UserLocation): UserLocation | null {
    if (!Number.isFinite(next.lat) || !Number.isFinite(next.lon)) {
      return null;
    }

    const acc = next.accuracyMeters;
    const hadRecentGoodFix =
      this.lastAccepted != null &&
      (this.lastAccepted.accuracyMeters ?? 999) <= 25 &&
      next.timestamp - this.lastGoodFixMs <= 15_000;

    if (hadRecentGoodFix && acc != null && acc > 80) {
      return null;
    }

    if (this.lastAccepted) {
      const moved = haversineMeters(
        [this.lastAccepted.lon, this.lastAccepted.lat],
        [next.lon, next.lat]
      );
      const isStationary = (next.speedMps ?? 0) < 0.5 && (this.lastAccepted.speedMps ?? 0) < 0.5;
      if (isStationary && moved < 2.2 && next.timestamp - this.lastAccepted.timestamp < 10_000) {
        return null;
      }
    }

    this.lastAccepted = next;
    if (acc != null && acc <= 25) {
      this.lastGoodFixMs = next.timestamp;
    }
    return next;
  }
}

export interface CameraFollowSnapshot {
  lon: number;
  lat: number;
  bearing: number | null;
  mode: CameraMode;
  bottomPadding: number;
  topPadding: number;
  timestamp: number;
}

export interface CameraFollowTarget {
  lon: number;
  lat: number;
  bearing: number | null;
  mode: CameraMode;
  bottomPadding: number;
  topPadding: number;
  nowMs: number;
}

/**
 * Decides whether a follow/3D-chase camera animation should fire.
 * - Ignores heading changes in 2D north-up `'follow'` mode.
 * - Requires >= 8° bearing delta (in `'compass3d'`) or >= 2.5m movement and >= 320ms cadence.
 */
export function shouldUpdateFollowCamera(
  prev: CameraFollowSnapshot | null,
  next: CameraFollowTarget
): boolean {
  if (next.mode === 'free') return false;
  if (
    !prev ||
    prev.mode !== next.mode ||
    Math.abs(prev.bottomPadding - next.bottomPadding) > 2 ||
    Math.abs(prev.topPadding - next.topPadding) > 2
  ) {
    return true;
  }

  if (next.nowMs - prev.timestamp < 320) {
    return false;
  }

  const movedMeters = haversineMeters([prev.lon, prev.lat], [next.lon, next.lat]);
  if (movedMeters >= 2.5) {
    return true;
  }

  if (next.mode === 'compass3d' && next.bearing != null) {
    if (prev.bearing == null || angleDiffDegrees(prev.bearing, next.bearing) >= 8) {
      return true;
    }
  }

  return false;
}
