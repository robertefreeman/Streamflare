import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API_KEY, BASE, nwsResponder } from "./helpers";

// End-to-end: the official SDK v2 client talks to the Worker in-process.
// Routing `fetch` through exports.default.fetch avoids needing a network port.
const workerFetch = ((url: string | URL, init?: RequestInit) =>
  exports.default.fetch(String(url), init)) as typeof fetch;

async function connect(token: string | null = API_KEY) {
  const client = new Client({ name: "e2e", version: "0.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
    fetch: workerFetch,
    ...(token === null ? {} : { authProvider: { token: async () => token } }),
  });
  await client.connect(transport);
  return { client, transport };
}

afterEach(() => vi.restoreAllMocks());

describe("official @modelcontextprotocol/client", () => {
  it("connects, discovers server info, and lists tools", async () => {
    const { client, transport } = await connect();
    try {
      expect(client.getServerVersion()?.name).toBe("streamflare");
      expect(client.getServerCapabilities()?.tools).toBeDefined();
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toEqual(["get-alerts", "get-forecast"]);
    } finally {
      await transport.close();
    }
  });

  it("calls a tool through the full stack", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(
      nwsResponder({
        "/alerts": { features: [{ properties: { event: "E2E Advisory", areaDesc: "Nowhere", severity: "Minor", status: "Actual", headline: "h" } }] },
      }) as typeof fetch,
    );
    const { client, transport } = await connect();
    try {
      const result = await client.callTool({ name: "get-alerts", arguments: { state: "ca" } });
      expect(result.isError).toBeFalsy();
      const first = (result.content as Array<{ type: string; text: string }>)[0];
      expect(first.text).toContain("Active alerts for CA");
      expect(first.text).toContain("E2E Advisory");
    } finally {
      await transport.close();
    }
  });

  it("surfaces tool-level failures as isError, not exceptions", async () => {
    const { client, transport } = await connect();
    try {
      const result = await client.callTool({ name: "get-alerts", arguments: { state: "NOPE" } });
      expect(result.isError).toBe(true);
    } finally {
      await transport.close();
    }
  });

  it("is refused with HTTP 401 when no token is sent", async () => {
    await expect(connect(null)).rejects.toMatchObject({ name: expect.any(String), message: expect.stringContaining("unauthorized") });
  });

  it("is refused as Unauthorized when the token is wrong", async () => {
    await expect(connect("wrong-token")).rejects.toThrow(/unauthorized/i);
  });
});
