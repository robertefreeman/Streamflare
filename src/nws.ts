/** Minimal National Weather Service client: timeout, bounded body, edge-cached (custom domains). */

const TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

/** Cache lifetimes in seconds. Grid lookups are effectively static; alerts and forecasts are not. */
export const TTL = { points: 86_400, forecast: 600, alerts: 60 } as const;

export interface NwsConfig {
  baseUrl: string;
  userAgent: string;
  /** Schedules background work (cache writes) past the response. */
  waitUntil?: (p: Promise<unknown>) => void;
}

export function nwsConfig(env: Env, ctx?: ExecutionContext): NwsConfig {
  return {
    baseUrl: env.WEATHER_API_BASE_URL,
    userAgent: env.USER_AGENT,
    waitUntil: ctx ? (p) => ctx.waitUntil(p) : undefined,
  };
}

export class NwsError extends Error {}

/**
 * GET JSON from NWS. With `ttl` (seconds), responses are served from / written to the Cache API.
 * The Cache API is a no-op on workers.dev; it takes effect on custom domains.
 * Cache failures never fail the call: we fall through to the network.
 */
export async function nwsGet<T>(cfg: NwsConfig, urlOrPath: string, ttl?: number): Promise<T> {
  const url = urlOrPath.startsWith("http") ? urlOrPath : `${cfg.baseUrl}${urlOrPath}`;
  const cache = ttl ? caches.default : undefined;
  const cacheKey = new Request(url, { method: "GET" });

  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return (await hit.json()) as T;
    } catch {
      // treat as a miss
    }
  }

  const res = await fetch(url, {
    headers: { "User-Agent": cfg.userAgent, Accept: "application/geo+json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new NwsError(`NWS responded ${res.status}`);

  const body = await res.text();
  if (body.length > MAX_BODY_BYTES) throw new NwsError("NWS response too large");

  if (cache && ttl) {
    const put = cache
      .put(
        cacheKey,
        new Response(body, {
          headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${ttl}` },
        }),
      )
      .catch(() => {});
    if (cfg.waitUntil) cfg.waitUntil(put);
    else await put;
  }

  return JSON.parse(body) as T;
}

export interface AlertsResponse {
  features: Array<{
    properties: {
      event?: string;
      areaDesc?: string;
      severity?: string;
      status?: string;
      headline?: string;
    };
  }>;
}

export interface PointsResponse {
  properties: { forecast?: string };
}

export interface ForecastResponse {
  properties: {
    periods: Array<{
      name?: string;
      temperature?: number;
      temperatureUnit?: string;
      windSpeed?: string;
      windDirection?: string;
      shortForecast?: string;
    }>;
  };
}
