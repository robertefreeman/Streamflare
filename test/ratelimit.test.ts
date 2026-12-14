import { env } from "cloudflare:workers";
import { createExecutionContext } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/worker";
import { API_KEY, BASE } from "./helpers";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
};

function mcpRequest(headers: Record<string, string> = {}, method = "POST") {
  return new Request(`${BASE}/mcp`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2026-07-28",
      "Mcp-Method": "tools/list",
      Authorization: `Bearer ${API_KEY}`,
      ...headers,
    },
    body: method === "POST" ? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: META } }) : undefined,
  });
}

/** Call the Worker directly with a substituted RATE_LIMITER binding. */
async function call(limiter: unknown, request: Request) {
  const testEnv = { ...env, RATE_LIMITER: limiter } as unknown as Env;
  return worker.fetch(request as never, testEnv, createExecutionContext());
}

const allow = (seen: string[] = []) => ({
  limit: async ({ key }: { key: string }) => {
    seen.push(key);
    return { success: true };
  },
});
const deny = { limit: async () => ({ success: false }) };

describe("rate limiting", () => {
  it("returns 429 + Retry-After when the limiter says no, before auth runs", async () => {
    // No Authorization header at all: a 429 (not 401) proves the limiter runs first.
    const req = mcpRequest({ Authorization: "" });
    req.headers.delete("Authorization");
    const res = await call(deny, req);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "rate_limited" });
  });

  it("keys the limiter by client IP", async () => {
    const seen: string[] = [];
    const res = await call(allow(seen), mcpRequest({ "CF-Connecting-IP": "203.0.113.7" }));
    expect(res.status).toBe(200);
    expect(seen).toEqual(["203.0.113.7"]);
  });

  it("falls back to a shared 'unknown' key when no client IP header is present", async () => {
    const seen: string[] = [];
    await call(allow(seen), mcpRequest());
    expect(seen).toEqual(["unknown"]);
  });

  it("fails open (request still served) when the limiter throws", async () => {
    const res = await call({ limit: async () => { throw new Error("limiter down"); } }, mcpRequest());
    expect(res.status).toBe(200);
  });

  it("does not skip authentication when the limiter allows the request", async () => {
    const req = mcpRequest({ Authorization: "Bearer wrong-wrong-wrong-wrong" });
    const res = await call(allow(), req);
    expect(res.status).toBe(401);
  });

  it("is optional: works with no RATE_LIMITER binding at all", async () => {
    const res = await call(undefined, mcpRequest());
    expect(res.status).toBe(200);
  });

  it("does not rate-limit CORS preflight or the health route", async () => {
    const pre = await call(deny, mcpRequest({ Origin: "http://localhost:3000", "Access-Control-Request-Method": "POST" }, "OPTIONS"));
    expect(pre.status).not.toBe(429);
    const health = await call(deny, new Request(`${BASE}/`));
    expect(health.status).toBe(200);
  });
});
