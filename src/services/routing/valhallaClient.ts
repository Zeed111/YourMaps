import { Platform } from 'react-native';
import {
  disposeRouter,
  initRouter,
  isAvailable,
  route,
} from '../../../modules/yourmaps-native';
import type {
  ComputedRoute,
  LngLat,
  ManeuverStep,
  ManeuverType,
  RouteOptions,
  TravelMode,
  VoiceLanguage,
} from '@/types/map';
import { bearingDegrees, computeBbox, decodePolyline6, haversineMeters } from './polyline6';

interface ValhallaLocation {
  lat: number;
  lon: number;
  type: 'break';
}

export interface ValhallaRouteRequest {
  locations: ValhallaLocation[];
  costing: 'auto' | 'motor_scooter' | 'motorcycle' | 'pedestrian' | 'bicycle';
  costing_options: Record<string, Record<string, number | boolean>>;
  alternates: number;
  directions_options: {
    units: 'kilometers';
    language: 'en-US';
  };
}

interface RawValhallaManeuver {
  type?: number;
  instruction?: string;
  verbal_pre_transition_instruction?: string;
  verbal_post_transition_instruction?: string;
  street_names?: string[];
  length?: number; // kilometers when units=kilometers
  time?: number; // seconds
  begin_shape_index?: number;
  end_shape_index?: number;
  toll?: boolean;
  ferry?: boolean;
  roundabout_exit_count?: number;
}

interface RawValhallaLeg {
  shape?: string;
  maneuvers?: RawValhallaManeuver[];
  summary?: {
    length?: number;
    time?: number;
    has_toll?: boolean;
    has_ferry?: boolean;
  };
}

interface RawValhallaTrip {
  legs?: RawValhallaLeg[];
  summary?: {
    length?: number;
    time?: number;
    has_toll?: boolean;
    has_ferry?: boolean;
  };
}

interface RawValhallaResponse {
  trip?: RawValhallaTrip;
  alternates?: { trip?: RawValhallaTrip }[];
  error?: string;
  error_code?: number;
  code?: string;
  message?: string;
}

export interface StraightLinePreview {
  distanceMeters: number;
  bearingDegrees: number;
  coordinates: LngLat[];
}

export type OfflineRouteResult =
  | {
      ok: true;
      routes: ComputedRoute[];
    }
  | {
      ok: false;
      reason: 'web_unsupported' | 'pack_not_installed' | 'no_route' | 'error';
      message: string;
      straightLine: StraightLinePreview;
    };

let initializedTarPath: string | null = null;

/**
 * Builds a Valhalla JSON route request configured with Philippines-specific modes:
 * - `moto_small`: <400cc motorcycles (legally banned on PH expressways -> `motor_scooter` with `use_highways: 0`, `exclude_tolls: true`)
 * - `moto_big`: >=400cc big bikes (`motorcycle` with `use_highways: 0.9`, configurable tolls)
 * - `car`, `walk`, `bike`: standard multi-modal profiles on the same `valhalla_tiles.tar`
 */
export function buildValhallaRequest(
  origin: LngLat,
  destination: LngLat,
  options: RouteOptions,
  _language: VoiceLanguage = 'en'
): ValhallaRouteRequest {
  const locations: ValhallaLocation[] = [
    { lat: origin[1], lon: origin[0], type: 'break' },
    { lat: destination[1], lon: destination[0], type: 'break' },
  ];

  const { mode, avoidTolls, avoidFerries } = options;
  let costing: ValhallaRouteRequest['costing'];
  let costingOptions: Record<string, Record<string, number | boolean>>;

  switch (mode) {
    case 'moto_small':
      costing = 'motor_scooter';
      costingOptions = {
        motor_scooter: {
          top_speed: 65,
          use_highways: 0,
          use_tolls: 0,
          exclude_tolls: true,
          use_ferry: avoidFerries ? 0 : 1,
        },
      };
      break;
    case 'moto_big':
      costing = 'motorcycle';
      costingOptions = {
        motorcycle: {
          use_highways: 0.9,
          use_tolls: avoidTolls ? 0 : 1,
          exclude_tolls: avoidTolls,
          use_ferry: avoidFerries ? 0 : 1,
        },
      };
      break;
    case 'walk':
      costing = 'pedestrian';
      costingOptions = {
        pedestrian: {
          use_ferry: avoidFerries ? 0 : 1,
        },
      };
      break;
    case 'bike':
      costing = 'bicycle';
      costingOptions = {
        bicycle: {
          use_ferry: avoidFerries ? 0 : 1,
        },
      };
      break;
    case 'car':
    default:
      costing = 'auto';
      costingOptions = {
        auto: {
          use_tolls: avoidTolls ? 0 : 1,
          exclude_tolls: avoidTolls,
          use_ferry: avoidFerries ? 0 : 1,
        },
      };
      break;
  }

  return {
    locations,
    costing,
    costing_options: costingOptions,
    alternates: 2,
    directions_options: {
      units: 'kilometers',
      language: 'en-US',
    },
  };
}

function clampManeuverType(raw?: number): ManeuverType {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 38) {
    return raw as ManeuverType;
  }
  return 0;
}

function parseTrip(trip: RawValhallaTrip, routeId: string, mode: TravelMode): ComputedRoute | null {
  const legs = trip.legs ?? [];
  if (legs.length === 0) return null;

  const coordinates: LngLat[] = [];
  const steps: ManeuverStep[] = [];
  let hasToll = Boolean(trip.summary?.has_toll);
  let hasFerry = Boolean(trip.summary?.has_ferry);
  let shapeOffset = 0;

  for (const leg of legs) {
    const legCoords = leg.shape ? decodePolyline6(leg.shape) : [];
    const startIdx = coordinates.length === 0 ? 0 : 1;
    if (legCoords.length > startIdx) {
      for (let i = startIdx; i < legCoords.length; i++) {
        coordinates.push(legCoords[i]);
      }
    }

    for (const m of leg.maneuvers ?? []) {
      if (m.toll) hasToll = true;
      if (m.ferry) hasFerry = true;

      steps.push({
        index: steps.length,
        type: clampManeuverType(m.type),
        instruction: m.instruction ?? 'Continue',
        verbalPreTransition: m.verbal_pre_transition_instruction ?? m.instruction ?? 'Continue',
        verbalPostTransition: m.verbal_post_transition_instruction ?? '',
        streetNames: Array.isArray(m.street_names) ? m.street_names : [],
        lengthMeters: Math.round((m.length ?? 0) * 1000),
        durationSeconds: Math.round(m.time ?? 0),
        beginShapeIndex: Math.max(0, (m.begin_shape_index ?? 0) + shapeOffset),
        endShapeIndex: Math.max(0, (m.end_shape_index ?? 0) + shapeOffset),
        toll: m.toll,
        ferry: m.ferry,
        roundaboutExitCount: m.roundabout_exit_count,
      });
    }

    if (legCoords.length > 0) {
      shapeOffset = Math.max(0, coordinates.length - 1);
    }
  }

  if (coordinates.length < 2) return null;

  const distanceMeters = Math.round((trip.summary?.length ?? 0) * 1000);
  const durationSeconds = Math.round(trip.summary?.time ?? 0);

  return {
    id: routeId,
    summary: {
      distanceMeters,
      durationSeconds,
      hasToll,
      hasFerry,
    },
    coordinates,
    bbox: computeBbox(coordinates),
    steps,
    mode,
  };
}

/**
 * Parses a raw Valhalla JSON route response (primary trip + alternates) into `ComputedRoute[]`.
 */
export function parseValhallaResponse(
  rawJson: string | RawValhallaResponse,
  mode: TravelMode
): ComputedRoute[] {
  const data: RawValhallaResponse =
    typeof rawJson === 'string' ? (JSON.parse(rawJson) as RawValhallaResponse) : rawJson;

  if (data.error) {
    throw new Error(data.error);
  }
  if (data.message && !data.trip) {
    throw new Error(data.code ? `${data.code}: ${data.message}` : data.message);
  }

  const routes: ComputedRoute[] = [];
  if (data.trip) {
    const primary = parseTrip(data.trip, `route-0-${mode}`, mode);
    if (primary) routes.push(primary);
  }

  if (Array.isArray(data.alternates)) {
    data.alternates.forEach((alt, idx) => {
      if (alt?.trip) {
        const parsed = parseTrip(alt.trip, `route-${idx + 1}-${mode}`, mode);
        if (parsed) routes.push(parsed);
      }
    });
  }

  return routes;
}

export function computeStraightLinePreview(
  origin: LngLat,
  destination: LngLat
): StraightLinePreview {
  return {
    distanceMeters: Math.round(haversineMeters(origin, destination)),
    bearingDegrees: Math.round(bearingDegrees(origin, destination)),
    coordinates: [origin, destination],
  };
}

export async function resetRouterInstance(): Promise<void> {
  initializedTarPath = null;
  await disposeRouter();
}

/**
 * Computes an offline turn-by-turn route on-device using `YourMapsNative` (`valhalla-mobile`).
 * Gracefully returns a structured failure reason on Web or before the offline pack is installed.
 */
export async function computeOfflineRoute(
  origin: LngLat,
  destination: LngLat,
  options: RouteOptions,
  language: VoiceLanguage = 'en',
  valhallaTarPath?: string
): Promise<OfflineRouteResult> {
  const straightLine = computeStraightLinePreview(origin, destination);

  if (Platform.OS === 'web' || !isAvailable()) {
    return {
      ok: false,
      reason: 'web_unsupported',
      message:
        'Offline turn-by-turn routing runs on Android and iOS builds. Download the app to navigate offline.',
      straightLine,
    };
  }

  if (!valhallaTarPath) {
    return {
      ok: false,
      reason: 'pack_not_installed',
      message:
        'Download the Philippines Offline Pack in Offline Maps to calculate turn-by-turn directions.',
      straightLine,
    };
  }

  try {
    if (initializedTarPath !== valhallaTarPath) {
      await initRouter(valhallaTarPath);
      initializedTarPath = valhallaTarPath;
    }

    const request = buildValhallaRequest(origin, destination, options, language);
    const rawResponse = await route(JSON.stringify(request));
    const routes = parseValhallaResponse(rawResponse, options.mode);

    if (routes.length === 0) {
      return {
        ok: false,
        reason: 'no_route',
        message: 'No offline route found between these two locations.',
        straightLine,
      };
    }

    return { ok: true, routes };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to compute offline route.';
    const isNoPath =
      /no path|could not be found|unreachable|no route|no_?segment|impossible route|could not snap/i.test(
        message
      );
    return {
      ok: false,
      reason: isNoPath ? 'no_route' : 'error',
      message,
      straightLine,
    };
  }
}
