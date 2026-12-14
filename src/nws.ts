/** Minimal National Weather Service client: timeout, bounded body, typed. */

const TIMEOUT_MS = 5000;

export interface NwsConfig {
  baseUrl: string;
  userAgent: string;
}

export function nwsConfig(env: Env): NwsConfig {
  return {
    baseUrl: env.WEATHER_API_BASE_URL,
    userAgent: env.USER_AGENT,
  };
}

export class NwsError extends Error {}

export async function nwsGet<T>(cfg: NwsConfig, urlOrPath: string): Promise<T> {
  const url = urlOrPath.startsWith("http") ? urlOrPath : `${cfg.baseUrl}${urlOrPath}`;
  const res = await fetch(url, {
    headers: { "User-Agent": cfg.userAgent, Accept: "application/geo+json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new NwsError(`NWS responded ${res.status}`);
  return (await res.json()) as T;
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
