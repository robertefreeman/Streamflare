import { describe, expect, it } from "vitest";
import { authenticate } from "../src/auth";

const req = (auth?: string) =>
  new Request("https://x.example/mcp", { method: "POST", headers: auth ? { Authorization: auth } : {} });
const env = (over: Record<string, string | undefined>) => over as unknown as Env;
const GOOD_KEY = "unit-test-key-0123456789";

describe("authenticate() fail-closed behaviour", () => {
  it("returns 500 (never opens) when auth is required but MCP_API_KEY is unset", async () => {
    const r = await authenticate(req("Bearer anything"), env({ MCP_AUTH: "bearer" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(500);
  });

  it("returns 500 when MCP_API_KEY is an empty string", async () => {
    const r = await authenticate(req("Bearer "), env({ MCP_AUTH: "bearer", MCP_API_KEY: "" }));
    expect(r.ok).toBe(false);
  });

  it("treats an unset MCP_AUTH as required", async () => {
    const r = await authenticate(req(), env({ MCP_API_KEY: GOOD_KEY }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(401);
  });

  it.each(["", "k", "secret", "replace-me", "REPLACE-ME", "changeme", "my-secret", "123456789012345"])(
    "rejects unusable MCP_API_KEY %j with 500, even if the client sends that exact value",
    async (key) => {
      const r = await authenticate(req(`Bearer ${key}`), env({ MCP_AUTH: "bearer", MCP_API_KEY: key }));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.response.status).toBe(500);
    },
  );

  it("accepts a key of exactly the minimum length (16)", async () => {
    const key = "a".repeat(16);
    const r = await authenticate(req(`Bearer ${key}`), env({ MCP_AUTH: "bearer", MCP_API_KEY: key }));
    expect(r.ok).toBe(true);
  });

  it.each(["None", "NONE", "false", "off", "0", "true", " none", "none "])(
    "does not open for MCP_AUTH=%j (only exact \"none\")",
    async (value) => {
      const r = await authenticate(req(), env({ MCP_AUTH: value, MCP_API_KEY: GOOD_KEY }));
      expect(r.ok).toBe(false);
    },
  );

  it("opens only for the exact string \"none\"", async () => {
    const r = await authenticate(req(), env({ MCP_AUTH: "none" }));
    expect(r.ok).toBe(true);
  });

  it("accepts the right key and flags a wrong one as invalid_token", async () => {
    const ok = await authenticate(req(`Bearer ${GOOD_KEY}`), env({ MCP_AUTH: "bearer", MCP_API_KEY: GOOD_KEY }));
    expect(ok.ok).toBe(true);
    const bad = await authenticate(req("Bearer nope"), env({ MCP_AUTH: "bearer", MCP_API_KEY: GOOD_KEY }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.response.headers.get("WWW-Authenticate")).toContain("invalid_token");
  });
});
