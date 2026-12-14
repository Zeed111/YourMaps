import { decodePlusCode, isPlusCode } from './plusCode';

/**
 * Philippines-specific abbreviation & landmark expansions applied to user search queries.
 */
const PH_ABBREVIATION_MAP: Record<string, string> = {
  qc: 'quezon city',
  kyusi: 'quezon city',
  bgc: 'bonifacio global city',
  edsa: 'epifanio de los santos',
  ncr: 'metro manila',
  brgy: 'barangay',
  bgry: 'barangay',
  bgy: 'barangay',
  sta: 'santa',
  sto: 'santo',
  pob: 'poblacion',
  subd: 'subdivision',
  vill: 'village',
  moa: 'sm mall of asia',
  naia: 'ninoy aquino international airport',
  mcia: 'mactan cebu international airport',
  pitx: 'paranaque integrated terminal exchange',
  slex: 'south luzon expressway',
  nlex: 'north luzon expressway',
  sctex: 'subic clark tarlac expressway',
  tplex: 'tarlac pangasinan la union expressway',
  calax: 'cavite laguna expressway',
  cavitex: 'manila cavite expressway',
  cclex: 'cebu cordova link expressway',
  c5: 'circumferential road 5',
  up: 'university of the philippines',
  admu: 'ateneo de manila university',
  dlsu: 'de la salle university',
  ust: 'university of santo tomas',
  ave: 'avenue',
  blvd: 'boulevard',
  rd: 'road',
  st: 'street',
  hwy: 'highway',
  ospital: 'hospital',
  palengke: 'public market',
  botika: 'pharmacy',
  gasolinahan: 'gas',
  mt: 'mount',
  mtn: 'mountain',
  bundok: 'mount',
  bulkan: 'volcano',
  talon: 'falls',
  lawa: 'lake',
  isla: 'island',
  dagat: 'beach',
};

const COORD_REGEX = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/;

export interface ParsedDirectQuery {
  kind: 'coordinates' | 'plus_code';
  lat: number;
  lon: number;
  label: string;
}

/**
 * Folds diacritics (`ñ` -> `n`, `é` -> `e`), lowercases, and strips punctuation to clean tokens.
 */
export function foldDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ñ/gi, 'n');
}

/**
 * Parses direct geographic queries:
 * - Latitude/longitude pairs (`14.5547, 121.0244`)
 * - Full or short Plus Codes (`7Q63H2XM+8Q`)
 */
export function parseDirectGeoQuery(
  rawQuery: string,
  refLat = 14.5547,
  refLon = 121.0244
): ParsedDirectQuery | null {
  const trimmed = rawQuery.trim();
  if (!trimmed) return null;

  const coordMatch = COORD_REGEX.exec(trimmed);
  if (coordMatch) {
    const lat = Number(coordMatch[1]);
    const lon = Number(coordMatch[2]);
    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      return {
        kind: 'coordinates',
        lat,
        lon,
        label: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      };
    }
  }

  if (isPlusCode(trimmed)) {
    const decoded = decodePlusCode(trimmed, refLat, refLon);
    if (decoded) {
      return {
        kind: 'plus_code',
        lat: decoded.lat,
        lon: decoded.lon,
        label: trimmed.split(/\s+/)[0].toUpperCase(),
      };
    }
  }

  return null;
}

/**
 * Normalizes a PH query string into clean lowercase words plus expanded PH variants.
 */
export function normalizePhQuery(rawQuery: string): {
  cleaned: string;
  expanded: string;
  tokens: string[];
  expandedTokens: string[];
} {
  const cleaned = foldDiacritics(rawQuery)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { cleaned: '', expanded: '', tokens: [], expandedTokens: [] };
  }

  const tokens = cleaned.split(' ').filter(Boolean);
  const expandedTokens: string[] = [];

  for (const token of tokens) {
    const stripped = token.replace(/\.+$/, '');
    const replacement = PH_ABBREVIATION_MAP[stripped];
    if (replacement) {
      expandedTokens.push(...replacement.split(' '));
    } else {
      expandedTokens.push(stripped);
    }
  }

  return {
    cleaned,
    expanded: expandedTokens.join(' '),
    tokens,
    expandedTokens,
  };
}

/**
 * Builds a safe SQLite FTS5 `MATCH` expression supporting prefix autocomplete
 * and OR-expanding recognized PH abbreviations (e.g. `qc sm` -> `("qc"* OR "quezon"* "city"*) "sm"*`).
 * Escapes all FTS5 operator characters so user input can never throw a syntax error.
 */
export function buildFts5Query(rawQuery: string): string {
  const { tokens } = normalizePhQuery(rawQuery);
  if (tokens.length === 0) return '';

  const clauses: string[] = [];
  for (const rawToken of tokens.slice(0, 8)) {
    const safe = rawToken.replace(/[^a-z0-9]/g, '');
    if (!safe) continue;

    const expansion = PH_ABBREVIATION_MAP[safe];
    if (expansion) {
      const expTerms = expansion
        .split(' ')
        .map((t) => `"${t}"*`)
        .join(' ');
      clauses.push(`("${safe}"* OR (${expTerms}))`);
    } else {
      clauses.push(`"${safe}"*`);
    }
  }

  return clauses.join(' ');
}
