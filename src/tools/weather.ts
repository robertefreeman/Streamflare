import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import {
  nwsConfig,
  nwsGet,
  TTL,
  type AlertsResponse,
  type ForecastResponse,
  type PointsResponse,
} from "../nws.js";

// Schemas live at module scope: built once per isolate, not per request.
const alertsInput = z.object({
  state: z
    .string()
    .regex(/^[A-Za-z]{2}$/, "Two-letter US state code")
    .describe("Two-letter state code (e.g. CA, NY)"),
});

const forecastInput = z.object({
  latitude: z.number().min(-90).max(90).describe("Latitude of the location"),
  longitude: z.number().min(-180).max(180).describe("Longitude of the location"),
});

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const fail = (t: string) => ({ isError: true as const, content: [{ type: "text" as const, text: t }] });

export function registerWeatherTools(server: McpServer, env: Env, ctx?: ExecutionContext): void {
  const cfg = nwsConfig(env, ctx);

  server.registerTool(
    "get-alerts",
    {
      title: "Weather alerts",
      description: "Get active weather alerts for a US state",
      inputSchema: alertsInput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ state }) => {
      const code = state.toUpperCase();
      try {
        const data = await nwsGet<AlertsResponse>(cfg, `/alerts?area=${encodeURIComponent(code)}`, TTL.alerts);
        if (!data.features?.length) return text(`No active alerts for ${code}`);
        const body = data.features
          .map(({ properties: p }) =>
            [
              `Event: ${p.event ?? "Unknown"}`,
              `Area: ${p.areaDesc ?? "Unknown"}`,
              `Severity: ${p.severity ?? "Unknown"}`,
              `Status: ${p.status ?? "Unknown"}`,
              `Headline: ${p.headline ?? "No headline"}`,
              "---",
            ].join("\n"),
          )
          .join("\n");
        return text(`Active alerts for ${code}:\n\n${body}`);
      } catch (err) {
        return fail(`Failed to retrieve alerts: ${err instanceof Error ? err.message : "unknown error"}`);
      }
    },
  );

  server.registerTool(
    "get-forecast",
    {
      title: "Weather forecast",
      description: "Get the weather forecast for a US location",
      inputSchema: forecastInput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ latitude, longitude }) => {
      try {
        const points = await nwsGet<PointsResponse>(
          cfg,
          `/points/${latitude.toFixed(4)},${longitude.toFixed(4)}`,
          TTL.points,
        );
        const forecastUrl = points.properties?.forecast;
        if (!forecastUrl) {
          return fail("No forecast available. NWS only supports US locations.");
        }
        const forecast = await nwsGet<ForecastResponse>(cfg, forecastUrl, TTL.forecast);
        const periods = forecast.properties?.periods ?? [];
        if (!periods.length) return text("No forecast periods available");
        const body = periods
          .map((p) =>
            [
              `${p.name ?? "Unknown"}:`,
              `Temperature: ${p.temperature ?? "Unknown"}°${p.temperatureUnit ?? "F"}`,
              `Wind: ${p.windSpeed ?? "Unknown"} ${p.windDirection ?? ""}`.trimEnd(),
              p.shortForecast ?? "No forecast available",
              "---",
            ].join("\n"),
          )
          .join("\n");
        return text(`Forecast for ${latitude}, ${longitude}:\n\n${body}`);
      } catch (err) {
        return fail(`Failed to retrieve forecast: ${err instanceof Error ? err.message : "unknown error"}`);
      }
    },
  );
}
