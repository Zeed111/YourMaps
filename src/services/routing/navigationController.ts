import type {
  ComputedRoute,
  LngLat,
  NavigationProgress,
  VoiceLanguage,
} from '@/types/map';
import {
  formatPostTurnCue,
  formatReroutingCue,
  formatSpokenManeuver,
} from './maneuverPhrases';
import { computeCumulativeDistances, projectPointToPolyline } from './polyline6';

const OFF_ROUTE_THRESHOLD_METERS = 35;
const OFF_ROUTE_REROUTE_MS = 3000;
const REROUTE_COOLDOWN_MS = 15_000;
const ARRIVAL_THRESHOLD_METERS = 30;

let lastTriggeredRerouteMs: number | null = null;

/**
 * Resets the module-level reroute cooldown tracker (useful between tests or navigation sessions).
 */
export function resetRerouteCooldown(): void {
  lastTriggeredRerouteMs = null;
}

/**
 * Staged voice cue thresholds (checked in descending order, stored in `spokenAlertStage`):
 * - `0`: no cue spoken for the upcoming maneuver yet
 * - `3`: 500m advance alert spoken
 * - `2`: 150m prepare alert spoken
 * - `1`: <=35m immediate turn alert spoken
 */
const STAGE_500M = 3;
const STAGE_150M = 2;
const STAGE_35M = 1;

export interface NavigationUpdateResult {
  progress: NavigationProgress;
  offRouteSinceMs: number | null;
  lastRerouteAtMs?: number | null;
  shouldReroute: boolean;
  hasArrived: boolean;
  speechText?: string;
  isUrgentSpeech?: boolean;
}

/**
 * Creates the initial `NavigationProgress` snapshot when starting navigation on `route`.
 */
export function createInitialNavProgress(route: ComputedRoute): NavigationProgress {
  const firstStep = route.steps[0];
  const hasNext = route.steps.length > 1;
  return {
    activeStepIndex: 0,
    nextStepIndex: hasNext ? 1 : null,
    distanceToNextManeuverMeters: firstStep?.lengthMeters ?? route.summary.distanceMeters,
    remainingDistanceMeters: route.summary.distanceMeters,
    remainingDurationSeconds: route.summary.durationSeconds,
    snappedCoord: route.coordinates[0] ?? [121.0244, 14.5547],
    speedMps: 0,
    isOffRoute: false,
    isRerouting: false,
    spokenAlertStage: 0,
  };
}

/**
 * Pure, deterministic turn-by-turn navigation step updater.
 * - Snaps GPS to the route polyline
 * - Advances `activeStepIndex` as the user passes maneuver vertices
 * - Computes live distance to next maneuver, remaining distance, and remaining ETA
 * - Emits staged bilingual voice guidance cues (500m, 150m, 35m, plus post-turn reassurance)
 * - Triggers `shouldReroute: true` when >35m off-route continuously for >=3000ms
 */
export function updateNavigationProgress(
  route: ComputedRoute,
  prevProgress: NavigationProgress,
  gpsCoord: LngLat,
  speedMps: number,
  nowMs: number,
  offRouteSinceMs: number | null,
  language: VoiceLanguage = 'en',
  lastRerouteAtMs?: number | null
): NavigationUpdateResult {
  const coords = route.coordinates;
  const steps = route.steps;
  const cum = computeCumulativeDistances(coords);
  const projection = projectPointToPolyline(gpsCoord, coords, cum);

  const safeSpeedMps = Number.isFinite(speedMps) && speedMps >= 0 ? speedMps : 0;
  const isOffRoute = projection.distanceFromRouteMeters > OFF_ROUTE_THRESHOLD_METERS;

  const effectiveLastRerouteMs =
    lastRerouteAtMs !== undefined ? lastRerouteAtMs : lastTriggeredRerouteMs;
  const inRerouteCooldown =
    effectiveLastRerouteMs != null &&
    nowMs >= effectiveLastRerouteMs &&
    nowMs - effectiveLastRerouteMs < REROUTE_COOLDOWN_MS;

  let nextOffRouteSinceMs: number | null = null;
  let shouldReroute = false;

  if (isOffRoute) {
    nextOffRouteSinceMs = offRouteSinceMs ?? nowMs;
    if (
      !prevProgress.isRerouting &&
      !inRerouteCooldown &&
      nowMs - nextOffRouteSinceMs >= OFF_ROUTE_REROUTE_MS
    ) {
      shouldReroute = true;
      if (lastRerouteAtMs === undefined) {
        lastTriggeredRerouteMs = nowMs;
      }
    }
  }

  // Determine active step by finding the step whose shape range contains `projection.segmentIndex`
  let activeStepIndex = prevProgress.activeStepIndex;
  for (let i = Math.max(0, prevProgress.activeStepIndex); i < steps.length; i++) {
    const step = steps[i];
    if (projection.segmentIndex <= step.endShapeIndex) {
      activeStepIndex = i;
      break;
    }
    activeStepIndex = i;
  }

  const stepAdvanced = activeStepIndex > prevProgress.activeStepIndex;
  const activeStep = steps[activeStepIndex];
  const nextStepIndex = activeStepIndex + 1 < steps.length ? activeStepIndex + 1 : null;
  const upcomingStep = nextStepIndex !== null ? steps[nextStepIndex] : activeStep;

  // Distance to the end of the current step (where the upcoming maneuver occurs)
  const stepEndVertex = Math.min(
    coords.length - 1,
    activeStep ? activeStep.endShapeIndex : coords.length - 1
  );
  const stepEndAlongMeters = cum[stepEndVertex] ?? projection.totalRouteMeters;
  const distanceToNextManeuverMeters = Math.max(
    0,
    Math.round(stepEndAlongMeters - projection.distanceAlongRouteMeters)
  );

  const remainingDistanceMeters = Math.max(0, Math.round(projection.remainingRouteMeters));

  // Estimate remaining duration proportionally from Valhalla summary, blended with live speed if moving
  const totalDist = Math.max(1, route.summary.distanceMeters);
  const ratio = Math.min(1, remainingDistanceMeters / totalDist);
  const summaryEta = route.summary.durationSeconds * ratio;
  const remainingDurationSeconds =
    safeSpeedMps >= 2.5
      ? Math.round(summaryEta * 0.7 + (remainingDistanceMeters / safeSpeedMps) * 0.3)
      : Math.round(summaryEta);

  const hasArrived =
    remainingDistanceMeters <= ARRIVAL_THRESHOLD_METERS &&
    !isOffRoute &&
    activeStepIndex >= Math.max(0, steps.length - 2);

  let spokenAlertStage = stepAdvanced ? 0 : prevProgress.spokenAlertStage;
  let speechText: string | undefined;
  let isUrgentSpeech = false;

  if (shouldReroute) {
    speechText = formatReroutingCue(language);
    isUrgentSpeech = true;
  } else if (hasArrived && spokenAlertStage !== STAGE_35M) {
    const arriveStep = steps[steps.length - 1] ?? activeStep;
    if (arriveStep) {
      speechText = formatSpokenManeuver(arriveStep, 0, language);
      isUrgentSpeech = true;
      spokenAlertStage = STAGE_35M;
    }
  } else if (!isOffRoute && upcomingStep) {
    // Check staged alerts for the upcoming maneuver
    if (distanceToNextManeuverMeters <= 35 && spokenAlertStage !== STAGE_35M) {
      speechText = formatSpokenManeuver(upcomingStep, distanceToNextManeuverMeters, language);
      spokenAlertStage = STAGE_35M;
      isUrgentSpeech = true;
    } else if (
      distanceToNextManeuverMeters <= 150 &&
      distanceToNextManeuverMeters > 35 &&
      spokenAlertStage !== STAGE_150M &&
      spokenAlertStage !== STAGE_35M
    ) {
      speechText = formatSpokenManeuver(upcomingStep, distanceToNextManeuverMeters, language);
      spokenAlertStage = STAGE_150M;
    } else if (
      distanceToNextManeuverMeters <= 500 &&
      distanceToNextManeuverMeters > 150 &&
      spokenAlertStage === 0
    ) {
      speechText = formatSpokenManeuver(upcomingStep, distanceToNextManeuverMeters, language);
      spokenAlertStage = STAGE_500M;
    } else if (stepAdvanced && activeStep) {
      const postTurn = formatPostTurnCue(activeStep, language);
      if (postTurn) {
        speechText = postTurn;
      }
    }
  }

  return {
    progress: {
      activeStepIndex,
      nextStepIndex,
      distanceToNextManeuverMeters,
      remainingDistanceMeters,
      remainingDurationSeconds,
      snappedCoord: projection.snappedCoord,
      speedMps: safeSpeedMps,
      isOffRoute,
      isRerouting: prevProgress.isRerouting || shouldReroute,
      spokenAlertStage,
    },
    offRouteSinceMs: nextOffRouteSinceMs,
    lastRerouteAtMs: shouldReroute ? nowMs : effectiveLastRerouteMs,
    shouldReroute,
    hasArrived,
    speechText,
    isUrgentSpeech,
  };
}
