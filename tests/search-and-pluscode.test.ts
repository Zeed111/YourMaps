import assert from 'node:assert/strict';
import test from 'node:test';

import {
  reverseGeocodeBuiltin,
  searchBuiltinNearbyCategory,
  searchBuiltinPlaces,
} from '@/services/search/phBuiltinPlaces';
import {
  buildFts5Query,
  foldDiacritics,
  normalizePhQuery,
  parseDirectGeoQuery,
} from '@/services/search/phQueryNormalizer';
import { decodePlusCode, encodePlusCode, isPlusCode } from '@/services/search/plusCode';

test('phQueryNormalizer expands PH abbreviations and folds diacritics', () => {
  assert.equal(foldDiacritics('Parañaque / Las Piñas / Los Baños'), 'Paranaque / Las Pinas / Los Banos');

  const qc = normalizePhQuery('QC');
  assert.equal(qc.expanded, 'quezon city');

  const bgc = normalizePhQuery('BGC');
  assert.equal(bgc.expanded, 'bonifacio global city');

  const edsa = normalizePhQuery('EDSA');
  assert.equal(edsa.expanded, 'epifanio de los santos');

  const brgy = normalizePhQuery('Brgy. Sta. Cruz, Sto. Niño');
  assert.ok(brgy.expanded.includes('barangay'));
  assert.ok(brgy.expanded.includes('santa'));
  assert.ok(brgy.expanded.includes('santo'));
  assert.ok(brgy.expanded.includes('nino'));
});

test('buildFts5Query builds safe prefix FTS5 expressions with PH alias OR clauses', () => {
  const fts = buildFts5Query('QC SM North!');
  assert.ok(fts.includes('"qc"*'));
  assert.ok(fts.includes('"quezon"*'));
  assert.ok(fts.includes('"city"*'));
  assert.ok(fts.includes('"sm"*'));
  assert.ok(fts.includes('"north"*'));
  // Punctuation stripped so FTS5 operators cannot throw syntax errors
  assert.equal(fts.includes('!'), false);
});

test('parseDirectGeoQuery parses lat/lon pairs and Plus Codes', () => {
  const coords = parseDirectGeoQuery('14.5547, 121.0244');
  assert.ok(coords);
  assert.equal(coords.kind, 'coordinates');
  assert.ok(Math.abs(coords.lat - 14.5547) < 1e-6);
  assert.ok(Math.abs(coords.lon - 121.0244) < 1e-6);

  const makatiCode = encodePlusCode(14.5547, 121.0244);
  assert.equal(isPlusCode(makatiCode), true);
  const parsed = parseDirectGeoQuery(makatiCode);
  assert.ok(parsed);
  assert.equal(parsed.kind, 'plus_code');
  assert.ok(Math.abs(parsed.lat - 14.5547) < 0.001);
  assert.ok(Math.abs(parsed.lon - 121.0244) < 0.001);
});

test('plusCode encode/decode round-trip for Rizal Park, Makati, and Cebu City', () => {
  const samples = [
    { name: 'Rizal Park', lat: 14.5829, lon: 120.9794 },
    { name: 'Makati', lat: 14.5547, lon: 121.0244 },
    { name: 'Cebu City', lat: 10.3157, lon: 123.8854 },
  ];

  for (const s of samples) {
    const code = encodePlusCode(s.lat, s.lon);
    assert.ok(code.includes('+'), `${s.name} code should contain '+'`);
    assert.equal(isPlusCode(code), true);
    const decoded = decodePlusCode(code);
    assert.ok(decoded, `${s.name} should decode`);
    assert.ok(Math.abs(decoded.lat - s.lat) < 0.0005, `${s.name} lat within ~50m`);
    assert.ok(Math.abs(decoded.lon - s.lon) < 0.0005, `${s.name} lon within ~50m`);
  }

  assert.equal(isPlusCode('Quezon City'), false);
});

test('phBuiltinPlaces resolves QC, BGC, MOA, hospitals nearby, and offline reverse geocoding', () => {
  const qcHits = searchBuiltinPlaces('QC', [121.0244, 14.5547], 10);
  assert.ok(qcHits.length > 0);
  assert.ok(
    qcHits.some((p) => p.name.toLowerCase().includes('quezon city')),
    'Searching QC should match Quezon City'
  );

  const bgcHits = searchBuiltinPlaces('BGC', [121.0244, 14.5547], 10);
  assert.ok(bgcHits.some((p) => p.name === 'Bonifacio Global City'));

  const hospitals = searchBuiltinNearbyCategory(
    'hospital',
    [120.9, 14.45, 121.15, 14.7],
    [121.0244, 14.5547],
    10
  );
  assert.ok(hospitals.length >= 2);
  assert.ok(hospitals.every((h) => h.category === 'hospital'));
  assert.ok(
    (hospitals[0].distanceMeters ?? 0) <= (hospitals[1].distanceMeters ?? Infinity),
    'Nearby category results should be sorted by distance'
  );

  const rev = reverseGeocodeBuiltin(14.5553, 121.0484);
  assert.ok(rev.plusCode.includes('+'));
  assert.ok(rev.name.length > 0);
  assert.equal(rev.isDroppedPin, true);
});

test('nationwide PH mountain and nature queries expand Mt./Bundok and resolve major peaks', () => {
  const mtNorm = normalizePhQuery('Mt. Pulag');
  assert.equal(mtNorm.expanded, 'mount pulag');

  const pulag = searchBuiltinPlaces('Mt Pulag', [121.0244, 14.5547], 10);
  assert.ok(pulag.some((p) => p.name === 'Mount Pulag'));

  const apo = searchBuiltinPlaces('Bundok Apo', [121.0244, 14.5547], 10);
  assert.ok(apo.some((p) => p.name === 'Mount Apo'));

  const osmena = searchBuiltinPlaces('Osmena Peak', [121.0244, 14.5547], 10);
  assert.ok(osmena.some((p) => p.name === 'Osmeña Peak'));

  const sagada = searchBuiltinPlaces('Sagada', [121.0244, 14.5547], 10);
  assert.ok(sagada.some((p) => p.name === 'Sagada'));
});
