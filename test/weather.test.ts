import { afterEach, describe, expect, it, vi } from "vitest";
import { callTool, nwsResponder } from "./helpers";

const textOf = (r: { json: any }) => r.json.result.content[0].text as string;

afterEach(() => vi.restoreAllMocks());

describe("get-alerts", () => {
  it("formats alerts and normalises the state to upper case", async () => {
    const seen: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      seen.push(String(input instanceof Request ? input.url : input));
      return nwsResponder({
        "/alerts": {
          features: [{ properties: { event: "Wind Advisory", areaDesc: "Test Area", severity: "Moderate", status: "Actual", headline: "Windy" } }],
        },
      })(input as RequestInfo);
    });
    const r = await callTool("get-alerts", { state: "tx" });
    expect(r.json.result.isError).toBeUndefined();
    expect(textOf(r)).toContain("Active alerts for TX");
    expect(textOf(r)).toContain("Event: Wind Advisory");
    expect(seen[0]).toContain("/alerts?area=TX");
  });

  it("reports no alerts cleanly", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(nwsResponder({ "/alerts": { features: [] } }) as typeof fetch);
    const r = await callTool("get-alerts", { state: "OR" });
    expect(textOf(r)).toBe("No active alerts for OR");
  });

  it.each(["", "W", "WAX", "W1", "WA&x=1", "../etc"])("rejects invalid state %j before any network call", async (state) => {
    const spy = vi.spyOn(globalThis, "fetch");
    const r = await callTool("get-alerts", { state });
    expect(r.json.result.isError).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("returns isError (not a protocol error) when NWS fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("boom", { status: 503 }));
    const r = await callTool("get-alerts", { state: "NV" });
    expect(r.status).toBe(200);
    expect(r.json.result.isError).toBe(true);
    expect(textOf(r)).toContain("503");
  });

  it("returns isError when the upstream call throws (e.g. timeout)", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    const r = await callTool("get-alerts", { state: "ID" });
    expect(r.json.result.isError).toBe(true);
  });

  it("rejects an oversized upstream body", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("x".repeat(2 * 1024 * 1024 + 1)));
    const r = await callTool("get-alerts", { state: "MT" });
    expect(r.json.result.isError).toBe(true);
    expect(textOf(r)).toContain("too large");
  });
});

describe("get-forecast", () => {
  const forecastRoutes = (extra = {}) => ({
    "/points/": { properties: { forecast: "https://api.weather.gov/gridpoints/TST/1,1/forecast" } },
    "/gridpoints/": {
      properties: { periods: [{ name: "Today", temperature: 70, temperatureUnit: "F", windSpeed: "5 mph", windDirection: "N", shortForecast: "Sunny" }] },
    },
    ...extra,
  });

  it("chains points -> forecast and formats periods", async () => {
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      urls.push(String(input instanceof Request ? input.url : input));
      return nwsResponder(forecastRoutes())(input as RequestInfo);
    });
    const r = await callTool("get-forecast", { latitude: 11.1111, longitude: -22.2222 });
    expect(r.json.result.isError).toBeUndefined();
    expect(textOf(r)).toContain("Today:");
    expect(textOf(r)).toContain("Temperature: 70°F");
    expect(textOf(r)).toContain("Wind: 5 mph N");
    expect(urls[0]).toContain("/points/11.1111,-22.2222");
    expect(urls[1]).toContain("/gridpoints/TST/1,1/forecast");
  });

  it.each([
    [91, 0],
    [-91, 0],
    [0, 181],
    [0, -181],
  ])("rejects out-of-range coordinates (%d, %d)", async (latitude, longitude) => {
    const spy = vi.spyOn(globalThis, "fetch");
    const r = await callTool("get-forecast", { latitude, longitude });
    expect(r.json.result.isError).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });

  it("rejects non-numeric coordinates", async () => {
    const r = await callTool("get-forecast", { latitude: "47", longitude: "-122" });
    expect(r.json.result.isError).toBe(true);
  });

  it("reports a clear error for non-US points (404 from NWS)", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}", { status: 404 }));
    const r = await callTool("get-forecast", { latitude: 0.0001, longitude: 0.0001 });
    expect(r.json.result.isError).toBe(true);
    expect(textOf(r)).toContain("404");
  });

  it("handles a points response with no forecast URL", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(nwsResponder({ "/points/": { properties: {} } }) as typeof fetch);
    const r = await callTool("get-forecast", { latitude: 33.3333, longitude: 44.4444 });
    expect(r.json.result.isError).toBe(true);
    expect(textOf(r)).toContain("US locations");
  });

  it("sends the configured User-Agent to NWS", async () => {
    let ua = "";
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      ua = new Headers(init?.headers).get("User-Agent") ?? "";
      return nwsResponder(forecastRoutes())(input as RequestInfo);
    });
    await callTool("get-forecast", { latitude: 55.5555, longitude: 66.6666 });
    expect(ua).toContain("streamflare");
  });
});
