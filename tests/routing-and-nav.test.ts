import assert from 'node:assert/strict';
import test from 'node:test';

import type { ComputedRoute, LngLat, ManeuverStep } from '@/types/map';
import {
  formatDistanceSpoken,
  formatManeuverBanner,
  formatReroutingCue,
  formatSpokenManeuver,
} from '@/services/routing/maneuverPhrases';
import {
  createInitialNavProgress,
  resetRerouteCooldown,
  updateNavigationProgress,
} from '@/services/routing/navigationController';
import {
  computeBbox,
  computeCumulativeDistances,
  decodePolyline6,
  haversineMeters,
  projectPointToPolyline,
} from '@/services/routing/polyline6';
import {
  buildValhallaRequest,
  parseValhallaResponse,
} from '@/services/routing/valhallaClient';

function encodePolyline6(coords: LngLat[]): string {
  let lastLat = 0;
  let lastLon = 0;
  let output = '';

  const encodeValue = (v: number) => {
    let val = v < 0 ? ~(v << 1) : v << 1;
    while (val >= 0x20) {
      output += String.fromCharCode((0x20 | (val & 0x1f)) + 63);
      val >>= 5;
    }
    output += String.fromCharCode(val + 63);
  };

  for (const [lon, lat] of coords) {
    const iLat = Math.round(lat * 1e6);
    const iLon = Math.round(lon * 1e6);
    encodeValue(iLat - lastLat);
    encodeValue(iLon - lastLon);
    lastLat = iLat;
    lastLon = iLon;
  }
  return output;
}

test('polyline6 decodes precision-6 coordinates and projects GPS onto route accurately', () => {
  const original: LngLat[] = [
    [121.0244, 14.5547],
    [121.03, 14.5547],
    [121.03, 14.56],
  ];
  const encoded = encodePolyline6(original);
  const decoded = decodePolyline6(encoded);

  assert.equal(decoded.length, original.length);
  for (let i = 0; i < original.length; i++) {
    assert.ok(Math.abs(decoded[i][0] - original[i][0]) < 1e-6);
    assert.ok(Math.abs(decoded[i][1] - original[i][1]) < 1e-6);
  }

  const dist = haversineMeters(original[0], original[1]);
  assert.ok(dist > 550 && dist < 650, `Expected ~600m segment, got ${dist}`);

  const bbox = computeBbox(decoded);
  const expectedBbox = [121.0244, 14.5547, 121.03, 14.56];
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(bbox[i] - expectedBbox[i]) < 1e-6);
  }

  // Point slightly north (~11m) of the midpoint of segment 0
  const proj = projectPointToPolyline([121.0272, 14.5548], decoded);
  assert.equal(proj.segmentIndex, 0);
  assert.ok(proj.distanceFromRouteMeters > 8 && proj.distanceFromRouteMeters < 15);
  assert.ok(Math.abs(proj.snappedCoord[1] - 14.5547) < 1e-5);

  const cum1 = computeCumulativeDistances(decoded);
  const cum2 = computeCumulativeDistances(decoded);
  assert.equal(cum1, cum2, 'Expected computeCumulativeDistances to reuse cached array for same coords');
});

test('buildValhallaRequest enforces PH <400cc motorcycle expressway ban and toll/ferry options', () => {
  const origin: LngLat = [121.0244, 14.5547];
  const dest: LngLat = [121.0507, 14.5506];

  const motoSmall = buildValhallaRequest(origin, dest, {
    mode: 'moto_small',
    avoidTolls: false, // Even if false, <400cc must strictly exclude PH expressways/tolls
    avoidFerries: true,
  });
  assert.equal(motoSmall.costing, 'motor_scooter');
  assert.equal(motoSmall.costing_options.motor_scooter.use_highways, 0);
  assert.equal(motoSmall.costing_options.motor_scooter.use_tolls, 0);
  assert.equal(motoSmall.costing_options.motor_scooter.exclude_tolls, true);
  assert.equal(motoSmall.costing_options.motor_scooter.use_ferry, 0);

  const motoBig = buildValhallaRequest(origin, dest, {
    mode: 'moto_big',
    avoidTolls: false,
    avoidFerries: false,
  });
  assert.equal(motoBig.costing, 'motorcycle');
  assert.equal(motoBig.costing_options.motorcycle.use_highways, 0.9);
  assert.equal(motoBig.costing_options.motorcycle.exclude_tolls, false);

  const carNoToll = buildValhallaRequest(origin, dest, {
    mode: 'car',
    avoidTolls: true,
    avoidFerries: true,
  });
  assert.equal(carNoToll.costing, 'auto');
  assert.equal(carNoToll.costing_options.auto.use_tolls, 0);
  assert.equal(carNoToll.costing_options.auto.exclude_tolls, true);
  assert.equal(carNoToll.costing_options.auto.use_ferry, 0);
  assert.equal(carNoToll.alternates, 2);
});

test('parseValhallaResponse converts primary trip and alternates into ComputedRoute[]', () => {
  const shape1 = encodePolyline6([
    [121.0244, 14.5547],
    [121.03, 14.5547],
    [121.03, 14.56],
  ]);
  const shape2 = encodePolyline6([
    [121.0244, 14.5547],
    [121.0244, 14.56],
    [121.03, 14.56],
  ]);

  const mockValhallaJson = JSON.stringify({
    trip: {
      summary: { length: 1.2, time: 180, has_toll: false, has_ferry: false },
      legs: [
        {
          shape: shape1,
          maneuvers: [
            {
              type: 1,
              instruction: 'Drive east on Ayala Ave.',
              street_names: ['Ayala Ave'],
              length: 0.6,
              time: 90,
              begin_shape_index: 0,
              end_shape_index: 1,
            },
            {
              type: 15,
              instruction: 'Turn left onto EDSA.',
              street_names: ['EDSA'],
              length: 0.6,
              time: 90,
              begin_shape_index: 1,
              end_shape_index: 2,
            },
            {
              type: 4,
              instruction: 'You have arrived at your destination.',
              street_names: [],
              length: 0,
              time: 0,
              begin_shape_index: 2,
              end_shape_index: 2,
            },
          ],
        },
      ],
    },
    alternates: [
      {
        trip: {
          summary: { length: 1.5, time: 210, has_toll: true, has_ferry: false },
          legs: [
            {
              shape: shape2,
              maneuvers: [
                {
                  type: 1,
                  instruction: 'Head north on Skyway.',
                  street_names: ['Skyway'],
                  length: 1.5,
                  time: 210,
                  begin_shape_index: 0,
                  end_shape_index: 2,
                  toll: true,
                },
              ],
            },
          ],
        },
      },
    ],
  });

  const routes = parseValhallaResponse(mockValhallaJson, 'car');
  assert.equal(routes.length, 2);
  assert.equal(routes[0].summary.distanceMeters, 1200);
  assert.equal(routes[0].summary.durationSeconds, 180);
  assert.equal(routes[0].summary.hasToll, false);
  assert.equal(routes[0].steps.length, 3);
  assert.equal(routes[1].summary.hasToll, true);
  assert.equal(routes[1].coordinates.length, 3);
});

test('maneuverPhrases formats natural English and Tagalog/Taglish guidance cues', () => {
  const turnRightEdsa: ManeuverStep = {
    index: 1,
    type: 10,
    instruction: 'Turn right onto EDSA.',
    verbalPreTransition: 'Turn right onto EDSA',
    verbalPostTransition: '',
    streetNames: ['EDSA'],
    lengthMeters: 500,
    durationSeconds: 45,
    beginShapeIndex: 1,
    endShapeIndex: 2,
  };

  assert.equal(formatDistanceSpoken(200, 'tl'), '200 metro');
  assert.equal(formatDistanceSpoken(200, 'en'), '200 meters');

  const spokenTl = formatSpokenManeuver(turnRightEdsa, 200, 'tl');
  assert.equal(spokenTl, 'Sa 200 metro, lumiko pakanan sa EDSA');

  const spokenEn = formatSpokenManeuver(turnRightEdsa, 200, 'en');
  assert.equal(spokenEn, 'In 200 meters, turn right onto EDSA');

  const arriveStep: ManeuverStep = {
    index: 2,
    type: 4,
    instruction: 'You have arrived at your destination.',
    verbalPreTransition: 'You have arrived at your destination.',
    verbalPostTransition: '',
    streetNames: [],
    lengthMeters: 0,
    durationSeconds: 0,
    beginShapeIndex: 2,
    endShapeIndex: 2,
  };
  assert.equal(formatManeuverBanner(arriveStep, 'tl'), 'Dumating ka na sa destinasyon');
  assert.equal(formatReroutingCue('tl'), 'Naghahanap ng bagong ruta');
});

test('navigationController advances steps, fires staged voice cues (500m/150m/35m), and triggers reroute after >35m for >=3s', () => {
  // Straight eastward 1000m leg (~0.0093 deg lon at 14.55N) followed by a northward 300m leg
  const coords: LngLat[] = [
    [121.02, 14.5547],
    [121.0293, 14.5547], // ~1001m east (turn left here)
    [121.0293, 14.5574], // ~300m north (destination)
  ];

  const route: ComputedRoute = {
    id: 'test-route',
    mode: 'car',
    summary: {
      distanceMeters: 1300,
      durationSeconds: 130,
      hasToll: false,
      hasFerry: false,
    },
    coordinates: coords,
    bbox: computeBbox(coords),
    steps: [
      {
        index: 0,
        type: 1,
        instruction: 'Head east on Ayala Ave',
        verbalPreTransition: 'Head east on Ayala Ave',
        verbalPostTransition: '',
        streetNames: ['Ayala Ave'],
        lengthMeters: 1000,
        durationSeconds: 100,
        beginShapeIndex: 0,
        endShapeIndex: 1,
      },
      {
        index: 1,
        type: 15,
        instruction: 'Turn left onto EDSA',
        verbalPreTransition: 'Turn left onto EDSA',
        verbalPostTransition: '',
        streetNames: ['EDSA'],
        lengthMeters: 300,
        durationSeconds: 30,
        beginShapeIndex: 1,
        endShapeIndex: 2,
      },
      {
        index: 2,
        type: 4,
        instruction: 'You have arrived at your destination',
        verbalPreTransition: 'You have arrived at your destination',
        verbalPostTransition: '',
        streetNames: [],
        lengthMeters: 0,
        durationSeconds: 0,
        beginShapeIndex: 2,
        endShapeIndex: 2,
      },
    ],
  };

  let progress = createInitialNavProgress(route);
  let offRouteSince: number | null = null;

  resetRerouteCooldown();

  // 1. ~400m before the turn -> triggers stage 3 (<=500m) Tagalog cue
  const r500 = updateNavigationProgress(
    route,
    progress,
    [121.0256, 14.5547],
    10,
    1000,
    offRouteSince,
    'tl'
  );
  assert.equal(r500.progress.isOffRoute, false);
  assert.equal(r500.progress.spokenAlertStage, 3);
  assert.ok(r500.speechText?.includes('pakaliwa sa EDSA'));
  progress = r500.progress;

  // 2. ~120m before the turn -> triggers stage 2 (<=150m)
  const r150 = updateNavigationProgress(
    route,
    progress,
    [121.0282, 14.5547],
    10,
    2000,
    offRouteSince,
    'tl'
  );
  assert.equal(r150.progress.spokenAlertStage, 2);
  assert.ok(r150.speechText);
  progress = r150.progress;

  // 3. ~20m before the turn -> triggers urgent stage 1 (<=35m)
  const r35 = updateNavigationProgress(
    route,
    progress,
    [121.0291, 14.5547],
    8,
    3000,
    offRouteSince,
    'tl'
  );
  assert.equal(r35.progress.spokenAlertStage, 1);
  assert.equal(r35.isUrgentSpeech, true);
  assert.ok(r35.speechText?.startsWith('Ngayon,'));
  progress = r35.progress;

  // 4. Off-route ~80m south of route at t=10000 -> NOT rerouting yet (<3000ms)
  const off1 = updateNavigationProgress(
    route,
    progress,
    [121.026, 14.554],
    10,
    10000,
    null,
    'en'
  );
  assert.equal(off1.progress.isOffRoute, true);
  assert.equal(off1.shouldReroute, false);
  assert.equal(off1.offRouteSinceMs, 10000);
  progress = off1.progress;
  offRouteSince = off1.offRouteSinceMs;

  // 5. Still off-route at t=13200 (>=3000ms) -> triggers reroute!
  const off2 = updateNavigationProgress(
    route,
    progress,
    [121.026, 14.554],
    10,
    13200,
    offRouteSince,
    'en'
  );
  assert.equal(off2.progress.isOffRoute, true);
  assert.equal(off2.shouldReroute, true);
  assert.equal(off2.progress.isRerouting, true);
  assert.equal(off2.speechText, 'Rerouting');

  // 6. Reroute finishes (or fails) while still off-route: cooldown suppresses another reroute for 15s
  const postRerouteProgress = createInitialNavProgress(route);
  const offCooldown1 = updateNavigationProgress(
    route,
    postRerouteProgress,
    [121.026, 14.554],
    0,
    14000,
    null,
    'en'
  );
  assert.equal(offCooldown1.shouldReroute, false);

  const offCooldown2 = updateNavigationProgress(
    route,
    offCooldown1.progress,
    [121.026, 14.554],
    0,
    18000,
    offCooldown1.offRouteSinceMs,
    'en'
  );
  assert.equal(offCooldown2.shouldReroute, false, 'Expected reroute cooldown to block <15s re-trigger');

  // 7. Once >=15s have elapsed since last reroute (13200 + 15000 = 28200), reroute is permitted again
  const offAfterCooldown = updateNavigationProgress(
    route,
    offCooldown2.progress,
    [121.026, 14.554],
    0,
    29000,
    offCooldown2.offRouteSinceMs,
    'en'
  );
  assert.equal(offAfterCooldown.shouldReroute, true);
  assert.equal(offAfterCooldown.progress.isRerouting, true);
});
