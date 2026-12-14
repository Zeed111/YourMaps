import assert from 'node:assert/strict';
import test from 'node:test';

import {
  angleDiffDegrees,
  CircularHeadingFilter,
  PositionFilter,
  shouldUpdateFollowCamera,
} from '@/services/location/locationStabilizer';

test('CircularHeadingFilter wraps cleanly across 359° <-> 1° without jumping through 180°', () => {
  const filter = new CircularHeadingFilter();

  const first = filter.update({
    rawHeadingDeg: 358,
    accuracyLevel: 3,
    cameraMode: 'compass3d',
    nowMs: 1000,
  });
  assert.equal(first, 358);

  // Small hop across north (358° -> 2°) should stay near 0°/358°, never swing near 180°
  const second = filter.update({
    rawHeadingDeg: 2,
    accuracyLevel: 3,
    cameraMode: 'compass3d',
    nowMs: 1200,
  });
  if (second !== null) {
    assert.ok(angleDiffDegrees(second, 0) < 10, `Expected near 0°, got ${second}`);
  }
});

test('CircularHeadingFilter absorbs ±10° hand-shake jitter in follow mode and tracks sustained turns', () => {
  const filter = new CircularHeadingFilter();
  assert.equal(
    filter.update({
      rawHeadingDeg: 90,
      accuracyLevel: 3,
      cameraMode: 'compass3d',
      nowMs: 1000,
    }),
    90
  );

  // Rapid ±10° shake every 180ms should be absorbed by EMA + 6.5° deadband
  const shakeSamples = [98, 82, 99, 81, 97, 83, 96, 84];
  let emittedDuringShake = 0;
  shakeSamples.forEach((deg, idx) => {
    const out = filter.update({
      rawHeadingDeg: deg,
      accuracyLevel: 3,
      cameraMode: 'compass3d',
      nowMs: 1200 + idx * 180,
    });
    if (out !== null) emittedDuringShake++;
  });
  assert.equal(emittedDuringShake, 0, 'Shake jitter should not trigger heading updates');

  // Sustained 90° -> 180° physical turn should converge and emit promptly
  let latest: number | null = null;
  for (let i = 0; i < 6; i++) {
    const out = filter.update({
      rawHeadingDeg: 180,
      accuracyLevel: 3,
      cameraMode: 'compass3d',
      nowMs: 3000 + i * 200,
    });
    if (out !== null) latest = out;
  }
  assert.ok(latest !== null && latest > 140, `Expected convergence toward 180°, got ${latest}`);
});

test('CircularHeadingFilter uses GPS course when cruising >= 1.8 m/s and ignores magnetometer shake', () => {
  const filter = new CircularHeadingFilter();
  assert.equal(
    filter.update({
      rawHeadingDeg: 45,
      accuracyLevel: 2,
      speedMps: 8,
      gpsCourseDeg: 90,
      cameraMode: 'compass3d',
      nowMs: 1000,
    }),
    90
  );

  // Wild ±40° compass readings while moving along 90° course are ignored
  const out = filter.update({
    rawHeadingDeg: 135,
    accuracyLevel: 1,
    speedMps: 8,
    gpsCourseDeg: 91,
    cameraMode: 'compass3d',
    nowMs: 1400,
  });
  assert.equal(out, null);
});

test('PositionFilter rejects stationary <2.2m drift and coarse accuracy spikes', () => {
  const filter = new PositionFilter();
  const base = {
    lat: 14.5547,
    lon: 121.0244,
    accuracyMeters: 8,
    speedMps: 0.1,
    timestamp: 10_000,
  };
  assert.ok(filter.accept(base));

  // ~1m stationary drift within 2s -> filtered out
  assert.equal(
    filter.accept({
      lat: 14.554709,
      lon: 121.0244,
      accuracyMeters: 10,
      speedMps: 0.2,
      timestamp: 12_000,
    }),
    null
  );

  // Coarse 150m jump right after good 8m fix -> filtered out
  assert.equal(
    filter.accept({
      lat: 14.556,
      lon: 121.026,
      accuracyMeters: 150,
      speedMps: 0.2,
      timestamp: 14_000,
    }),
    null
  );

  // Real ~12m movement with good fix -> accepted
  assert.ok(
    filter.accept({
      lat: 14.55481,
      lon: 121.0244,
      accuracyMeters: 9,
      speedMps: 1.4,
      timestamp: 16_000,
    })
  );
});

test('shouldUpdateFollowCamera ignores heading in 2D follow mode and enforces 8° deadband in compass3d', () => {
  const prev = {
    lon: 121.0244,
    lat: 14.5547,
    bearing: 90,
    mode: 'follow' as const,
    bottomPadding: 180,
    topPadding: 0,
    timestamp: 1000,
  };

  // Heading changes in 2D north-up follow mode should NOT trigger camera easeTo
  assert.equal(
    shouldUpdateFollowCamera(prev, {
      lon: 121.0244,
      lat: 14.5547,
      bearing: 210,
      mode: 'follow',
      bottomPadding: 180,
      topPadding: 0,
      nowMs: 1500,
    }),
    false
  );

  // Compass3d enforces 8° deadband and 320ms throttle
  const prev3d = { ...prev, mode: 'compass3d' as const };
  assert.equal(
    shouldUpdateFollowCamera(prev3d, {
      lon: 121.0244,
      lat: 14.5547,
      bearing: 120,
      mode: 'compass3d',
      bottomPadding: 180,
      topPadding: 0,
      nowMs: 1300,
    }),
    false
  );
  assert.equal(
    shouldUpdateFollowCamera(prev3d, {
      lon: 121.0244,
      lat: 14.5547,
      bearing: 96,
      mode: 'compass3d',
      bottomPadding: 180,
      topPadding: 0,
      nowMs: 1500,
    }),
    false
  );
  assert.equal(
    shouldUpdateFollowCamera(prev3d, {
      lon: 121.0244,
      lat: 14.5547,
      bearing: 100,
      mode: 'compass3d',
      bottomPadding: 180,
      topPadding: 0,
      nowMs: 1500,
    }),
    true
  );
});
