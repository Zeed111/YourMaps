/**
 * YourMaps Real-Time Traffic Edge Proxy (Cloudflare Worker)
 *
 * Security & quota-protection responsibilities:
 * 1. Keeps `TOMTOM_API_KEY` strictly server-side as an encrypted Cloudflare Secret.
 * 2. Enforces Philippines bounding-box geofencing and `z10..z18` zoom bounds.
 * 3. Enforces Web CORS allowlist while permitting native Android/iOS MapLibre clients.
 * 4. Edge-caches `.pbf` vector flow tiles for 90s so all PH users share cached tiles.
 * 5. Sanitizes all error responses so upstream URLs or API keys can never leak.
 */

export interface TrafficProxyEnv {
  TOMTOM_API_KEY?: string;
  ALLOWED_ORIGINS?: string;
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

interface WorkerCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

interface WorkerCacheStorage {
  default: WorkerCache;
}

const FLOW_TILE_PATH_RE = /^\/v1\/flow\/(\d{1,2})\/(\d+)\/(\d+)\.pbf$/;

const MIN_ZOOM = 10;
const MAX_ZOOM = 18;
const CACHE_TTL_SECONDS = 90;
const UPSTREAM_TIMEOUT_MS = 8_000;

/** Philippines bounds `[west, south, east, north]` with a small coastal tile margin. */
const PH_BOUNDS = {
  west: 114.15,
  south: 4.45,
  east: 126.75,
  north: 21.25,
} as const;

function tileIntersectsPhilippines(z: number, x: number, y: number): boolean {
  const n = 2 ** z;
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;

  return (
    east >= PH_BOUNDS.west &&
    west <= PH_BOUNDS.east &&
    north >= PH_BOUNDS.south &&
    south <= PH_BOUNDS.north
  );
}

function isAllowedOrigin(origin: string, env: TrafficProxyEnv): boolean {
  const configured = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (configured.includes(origin)) {
    return true;
  }

  try {
    const parsed = new URL(origin);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'yourmaps.com.ph' || parsed.hostname.endsWith('.yourmaps.com.ph'))
    ) {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

function buildCorsHeaders(origin: string | null, env: TrafficProxyEnv): Headers {
  const headers = new Headers();
  headers.set('Vary', 'Origin');
  headers.set('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type');
  headers.set('Access-Control-Max-Age', '86400');

  if (origin && isAllowedOrigin(origin, env)) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  return headers;
}

function jsonResponse(
  payload: Record<string, unknown>,
  status: number,
  corsHeaders: Headers,
  cacheControl = 'no-store'
): Response {
  const headers = new Headers(corsHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', cacheControl);
  return new Response(JSON.stringify(payload), { status, headers });
}

function getDefaultCache(): WorkerCache | null {
  const maybeCaches = (globalThis as unknown as { caches?: WorkerCacheStorage }).caches;
  return maybeCaches?.default ?? null;
}

function attachResponseHeaders(
  source: Response,
  corsHeaders: Headers,
  cacheState: 'HIT' | 'MISS'
): Response {
  const headers = new Headers(source.headers);
  corsHeaders.forEach((value, key) => {
    headers.set(key, value);
  });
  headers.set('X-Traffic-Cache', cacheState);
  return new Response(source.body, {
    status: source.status,
    headers,
  });
}

const worker = {
  async fetch(
    request: Request,
    env: TrafficProxyEnv,
    ctx: WorkerExecutionContext
  ): Promise<Response> {
    const origin = request.headers.get('Origin');
    if (origin && !isAllowedOrigin(origin, env)) {
      return new Response(JSON.stringify({ error: 'Origin not allowed' }), {
        status: 403,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const corsHeaders = buildCorsHeaders(origin, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
    }

    const url = new URL(request.url);

    // Lightweight reachability probe used by the app's `useTrafficFeed` hook
    if (url.pathname === '/health') {
      const configured = Boolean(env.TOMTOM_API_KEY?.trim());
      if (request.method === 'HEAD') {
        const headers = new Headers(corsHeaders);
        headers.set('Cache-Control', 'no-store');
        return new Response(null, { status: configured ? 200 : 503, headers });
      }
      return jsonResponse(
        {
          ok: configured,
          configured,
          ttlSeconds: CACHE_TTL_SECONDS,
        },
        configured ? 200 : 503,
        corsHeaders
      );
    }

    const match = FLOW_TILE_PATH_RE.exec(url.pathname);
    if (!match) {
      return jsonResponse({ error: 'Not found' }, 404, corsHeaders);
    }

    const z = Number.parseInt(match[1], 10);
    const x = Number.parseInt(match[2], 10);
    const y = Number.parseInt(match[3], 10);
    const maxCoord = 2 ** z;

    if (
      !Number.isInteger(z) ||
      !Number.isInteger(x) ||
      !Number.isInteger(y) ||
      z < MIN_ZOOM ||
      z > MAX_ZOOM ||
      x < 0 ||
      x >= maxCoord ||
      y < 0 ||
      y >= maxCoord
    ) {
      return jsonResponse({ error: 'Tile coordinates out of allowed range' }, 400, corsHeaders);
    }

    if (!tileIntersectsPhilippines(z, x, y)) {
      return jsonResponse(
        { error: 'Tile outside supported region' },
        403,
        corsHeaders,
        'public, max-age=86400'
      );
    }

    const apiKey = env.TOMTOM_API_KEY?.trim();
    if (!apiKey) {
      return jsonResponse({ error: 'Traffic service not configured' }, 503, corsHeaders);
    }

    // Canonical cache key ignores client query parameters (e.g. `?v=...`) so all PH users
    // hitting the same tile share one 90-second cached upstream response.
    const cache = getDefaultCache();
    const cacheKey = new Request(`${url.origin}/v1/flow/${z}/${x}/${y}.pbf`, { method: 'GET' });

    if (cache) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        return attachResponseHeaders(cached, corsHeaders, 'HIT');
      }
    }

    const upstreamUrl =
      `https://api.tomtom.com/traffic/map/4/tile/flow/relative/${z}/${x}/${y}.pbf` +
      `?key=${encodeURIComponent(apiKey)}` +
      '&tags=[traffic_level,road_type,road_closure]' +
      '&trafficLevelStep=0.05';

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    let upstream: Response;
    try {
      upstream = await fetch(upstreamUrl, {
        method: 'GET',
        signal: controller.signal,
      });
    } catch {
      return jsonResponse({ error: 'Upstream traffic provider unreachable' }, 502, corsHeaders);
    } finally {
      clearTimeout(timeoutId);
    }

    if (upstream.status === 429) {
      const headers = new Headers(corsHeaders);
      headers.set('Content-Type', 'application/json; charset=utf-8');
      headers.set('Cache-Control', 'no-store');
      headers.set('Retry-After', '60');
      return new Response(JSON.stringify({ error: 'Traffic rate limit exceeded' }), {
        status: 429,
        headers,
      });
    }

    // TomTom returns 204 for empty/ocean tiles with no monitored road flow
    if (upstream.status === 204) {
      const cacheableEmpty = new Response(null, {
        status: 204,
        headers: {
          'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}, s-maxage=${CACHE_TTL_SECONDS}`,
        },
      });
      if (cache) {
        ctx.waitUntil(cache.put(cacheKey, cacheableEmpty.clone()));
      }
      return attachResponseHeaders(cacheableEmpty, corsHeaders, 'MISS');
    }

    if (!upstream.ok) {
      return jsonResponse({ error: 'Upstream traffic provider error' }, 502, corsHeaders);
    }

    const tileBytes = await upstream.arrayBuffer();
    const cacheableTile = new Response(tileBytes, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.mapbox-vector-tile',
        'Cache-Control': `public, max-age=${CACHE_TTL_SECONDS}, s-maxage=${CACHE_TTL_SECONDS}, stale-while-revalidate=30`,
      },
    });

    if (cache) {
      ctx.waitUntil(cache.put(cacheKey, cacheableTile.clone()));
    }

    return attachResponseHeaders(cacheableTile, corsHeaders, 'MISS');
  },
};

export default worker;
