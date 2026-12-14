import { describe, expect, it } from "vitest";
import { rpc } from "./helpers";

describe("MCP 2026-07-28 protocol surface", () => {
  it("server/discover advertises the revision, tools, and cache hints", async () => {
    const { status, json } = await rpc("server/discover");
    expect(status).toBe(200);
    expect(json.result.supportedVersions).toContain("2026-07-28");
    expect(json.result.capabilities.tools).toBeDefined();
    expect(json.result.resultType).toBe("complete");
    expect(json.result.ttlMs).toBe(600_000);
    expect(json.result.cacheScope).toBe("public");
  });

  it("tools/list returns both tools in a deterministic order with cache fields", async () => {
    const a = await rpc("tools/list");
    const b = await rpc("tools/list");
    const names = (r: typeof a) => r.json.result.tools.map((t: { name: string }) => t.name);
    expect(names(a)).toEqual(["get-alerts", "get-forecast"]);
    expect(names(b)).toEqual(names(a));
    expect(a.json.result.ttlMs).toBe(600_000);
    expect(a.json.result.cacheScope).toBe("public");
  });

  it("tools declare JSON Schema inputs and read-only annotations", async () => {
    const { json } = await rpc("tools/list");
    for (const tool of json.result.tools) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.annotations.readOnlyHint).toBe(true);
    }
  });

  it("rejects a request whose protocol header is missing (header/body mismatch)", async () => {
    const { status, json } = await rpc("tools/list", {}, { headers: { "MCP-Protocol-Version": null } });
    expect(status).toBe(400);
    expect(json.error.code).toBe(-32020);
  });

  it("responds to a legacy 2025-era initialize (stateless compatibility)", async () => {
    const { exports } = await import("cloudflare:workers");
    const res = await exports.default.fetch("https://streamflare.example.com/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: "Bearer test-key-0123456789",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "old", version: "0" } },
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).toContain("2025-06-18");
    expect(body).toContain("streamflare");
  });
});
