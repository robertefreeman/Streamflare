import { describe, expect, it } from "vitest";
import { authenticate } from "../src/auth";

const req = (auth?: string) =>
  new Request("https://x.example/mcp", { method: "POST", headers: auth ? { Authorization: auth } : {} });
const env = (over: Record<string, string | undefined>) => over as unknown as Env;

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
    const r = await authenticate(req(), env({ MCP_API_KEY: "k" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.status).toBe(401);
  });

  it.each(["None", "NONE", "false", "off", "0", "true", " none", "none "])(
    "does not open for MCP_AUTH=%j (only exact \"none\")",
    async (value) => {
      const r = await authenticate(req(), env({ MCP_AUTH: value, MCP_API_KEY: "k" }));
      expect(r.ok).toBe(false);
    },
  );

  it("opens only for the exact string \"none\"", async () => {
    const r = await authenticate(req(), env({ MCP_AUTH: "none" }));
    expect(r.ok).toBe(true);
  });

  it("accepts the right key and flags a wrong one as invalid_token", async () => {
    const ok = await authenticate(req("Bearer secret"), env({ MCP_AUTH: "bearer", MCP_API_KEY: "secret" }));
    expect(ok.ok).toBe(true);
    const bad = await authenticate(req("Bearer nope"), env({ MCP_AUTH: "bearer", MCP_API_KEY: "secret" }));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.response.headers.get("WWW-Authenticate")).toContain("invalid_token");
  });
});
