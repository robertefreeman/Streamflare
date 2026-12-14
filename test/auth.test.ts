import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { API_KEY, BASE, rpc } from "./helpers";

describe("routing", () => {
  it("serves an unauthenticated health document at /", async () => {
    const res = await exports.default.fetch(`${BASE}/`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: "streamflare", endpoint: "/mcp" });
  });

  it("returns 404 for unknown paths", async () => {
    const res = await exports.default.fetch(`${BASE}/nope`);
    expect(res.status).toBe(404);
  });
});

describe("bearer auth", () => {
  it("rejects a missing Authorization header with 401 + WWW-Authenticate", async () => {
    const { status, res } = await rpc("tools/list", {}, { auth: false });
    expect(status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toContain("Bearer");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([
    ["wrong key", "Bearer wrong-key"],
    ["key prefix", `Bearer ${API_KEY.slice(0, 8)}`],
    ["key with extra suffix", `Bearer ${API_KEY}x`],
    ["raw key, no scheme", API_KEY],
    ["Basic scheme", `Basic ${API_KEY}`],
    ["empty bearer", "Bearer "],
  ])("rejects %s", async (_label, header) => {
    const { status, res } = await rpc("tools/list", {}, { auth: false, headers: { Authorization: header } });
    expect(status).toBe(401);
    expect(res.headers.get("WWW-Authenticate")).toBeTruthy();
  });

  it("accepts the correct key (scheme is case-insensitive)", async () => {
    const lower = await rpc("tools/list", {}, { auth: false, headers: { Authorization: `bearer ${API_KEY}` } });
    expect(lower.status).toBe(200);
    const normal = await rpc("tools/list");
    expect(normal.status).toBe(200);
  });

  it("does not echo the key or expected key in error bodies", async () => {
    const { text } = await rpc("tools/list", {}, { auth: false, headers: { Authorization: "Bearer guess-1234" } });
    expect(text).not.toContain(API_KEY);
    expect(text).not.toContain("guess-1234");
  });

  it("lets CORS preflight through without credentials", async () => {
    const res = await exports.default.fetch(`${BASE}/mcp`, {
      method: "OPTIONS",
      headers: { Origin: "http://localhost:3000", "Access-Control-Request-Method": "POST" },
    });
    expect(res.status).toBeLessThan(300);
  });
});

describe("origin validation", () => {
  it("rejects a foreign browser Origin even with a valid key", async () => {
    const { status } = await rpc("tools/list", {}, { headers: { Origin: "https://evil.example" } });
    expect(status).toBe(403);
  });

  it("allows requests with no Origin (non-browser clients)", async () => {
    const { status } = await rpc("tools/list");
    expect(status).toBe(200);
  });
});
