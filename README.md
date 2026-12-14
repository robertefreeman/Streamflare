# Streamflare

A stateless [MCP](https://modelcontextprotocol.io) server template for Cloudflare Workers. It targets MCP spec **2026-07-28** through the Agents SDK `createMcpHandler` and `@modelcontextprotocol/server` v2, and ships two example weather tools (US National Weather Service).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/robertefreeman/Streamflare)

> **Deploy button status.** Per the Cloudflare docs, a Wrangler repo's `.dev.vars.example` is read during setup to prompt for secrets, and the description for `MCP_API_KEY` comes from `package.json` (`cloudflare.bindings`). Not yet confirmed by a real button deploy. If the prompt is skipped, set the secret afterwards (below); until then `/mcp` returns 500 by design. Keys under 16 characters and common placeholders are rejected the same way.

## What you get

- **Stateless**: no sessions, no Durable Objects. A fresh `McpServer` is built per request.
- **Bearer auth, fail closed**: constant-time key check. A missing key or an unrecognised `MCP_AUTH` value rejects requests; it never opens the endpoint.
- **Origin and Host validation** from the handler, with optional allowlists.
- **Cache hints**: `server/discover` and `tools/list` carry `ttlMs` / `cacheScope`, and tools list in a fixed order.
- **Edge caching** of NWS responses (Cache API, custom domains only; see Limits).
- **Tests**: 73 tests (Vitest in the Workers runtime), including the official MCP client talking to the Worker.
- **Optional per-IP rate limit** via a Workers rate-limiting binding (coarse; see Limits).
- Legacy 2025-era clients are still answered: `initialize`, `tools/list` and `tools/call` were checked on a deployed Worker (the test suite only covers `initialize`). The old GET/DELETE session endpoints return 405.
- Checked against a deployed Worker with MCP Inspector 2.19.0 (`tools/list`, `tools/call`, tool error).

## Quick start

Requires Node >= 22.19.

```bash
npm install
cp .dev.vars.example .dev.vars        # then set MCP_API_KEY (openssl rand -base64 32)
npm run dev                           # http://localhost:8787
```

Call it (2026-07-28 requests carry the version in a header and in `_meta`):

```bash
curl -s localhost:8787/mcp \
  -H "Authorization: Bearer $MCP_API_KEY" \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/list' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
```

Or use a real client (MCP Inspector, or `@modelcontextprotocol/client`) with the header `Authorization: Bearer <key>`.

## Deploy

```bash
npx wrangler secret put MCP_API_KEY   # required before first use
npm run deploy
```

Review `npx wrangler deploy --dry-run` first. `wrangler.jsonc` sets `name`, `compatibility_date` and vars; rename the Worker for your project.

## Configuration

| Name | Kind | Purpose |
|---|---|---|
| `MCP_API_KEY` | secret | Bearer token clients must send. At least 16 characters; placeholders such as `replace-me` are rejected. Required unless `MCP_AUTH=none`. |
| `MCP_AUTH` | var | `bearer` (default). Exactly `none` disables auth: local dev only, set it in `.dev.vars`, never in `wrangler.jsonc`. |
| `ALLOWED_HOSTNAMES` | var | Comma-separated Host allowlist. Empty uses handler defaults (localhost, workers.dev). Set it on custom domains. |
| `ALLOWED_ORIGIN_HOSTNAMES` | var | Comma-separated browser Origin allowlist. Requests with no Origin are allowed. |
| `CORS_ORIGIN` | var | Single concrete origin for CORS responses. |
| `MCP_SERVER_NAME`, `MCP_SERVER_VERSION` | var | Reported in `server/discover`. |
| `RATE_LIMITER` | binding | Optional per-IP throttle, 120 requests/60 s per location. Edit or remove the `ratelimits` block in `wrangler.jsonc`. |
| `WEATHER_API_BASE_URL`, `USER_AGENT` | var | NWS client settings. NWS asks for an identifying User-Agent. |

After changing `wrangler.jsonc` or `.dev.vars.example`, run `npm run types` (types come from `.dev.vars.example`, so every secret the Worker reads must be listed there). CI fails if `worker-configuration.d.ts` is stale.

## Layout

```
src/worker.ts        object default export: routing, rate limit, auth gate, createMcpHandler
src/server.ts        createServer(env, ctx): per-request McpServer factory, cache hints
src/tools/index.ts   tool registry (fixed order = deterministic tools/list)
src/tools/weather.ts example tools: zod schemas at module scope, isError on failure
src/auth.ts          bearer check
src/nws.ts           NWS client: timeout, 2 MiB cap, Cache API
test/                Vitest (Workers pool) + official-client end-to-end
```

The Worker's default export must remain a plain object. Exporting the handler function itself makes Wrangler treat it as a `WorkerEntrypoint` class.

## Add a tool

1. Create `src/tools/my-tool.ts` exporting `registerMyTool(server, env, ctx?)` that calls `server.registerTool(name, { inputSchema: z.object({...}), annotations }, handler)`. Define schemas at module scope.
2. Return `{ isError: true, content: [...] }` for expected failures instead of throwing.
3. Add it to the `registrars` array in `src/tools/index.ts`.
4. Add tests under `test/`. Mock upstream calls with `vi.spyOn(globalThis, "fetch")`.

Tool order in the array is the order clients see. Append new tools rather than reordering, so client and LLM prompt caches stay valid.

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | `wrangler dev` |
| `npm test` | Vitest in the Workers runtime |
| `npm run typecheck` | `tsc --noEmit` for `src/` and `test/` (TypeScript 7) |
| `npm run types` | Regenerate `worker-configuration.d.ts` |
| `npm run deploy` | `wrangler deploy` |

## Limits and notes

- **Cache API is a no-op on `workers.dev`.** NWS caching only takes effect on a custom domain. Locally it works, so local timings flatter production.
- **Workers Free plan: probably over the CPU limit.** Free allows 10 ms CPU per request. Measured on a deployed Worker (Workers Paid account), `/mcp` requests used p50 ~14 ms, p95 ~35 ms, max 49 ms of CPU, and about a third of requests exceeded 10 ms. Most of that is the MCP SDK and handler, not the tools (an empty `McpServer` through the handler measured p50 ~9 ms). Cloudflare says isolates get some leeway before termination, and enforcement on the Free plan was **not** tested, so treat Free-plan fit as unproven and expect Workers Paid. Waiting on `fetch()` does not count as CPU.
- **Rate limiting is a coarse abuse throttle, not a strict limit.** The optional `RATE_LIMITER` binding allows 120 requests per minute per client IP per Cloudflare location. Cloudflare documents the counts as approximate. In a live test with the limit set to 10, sequential requests were not limited at all and a 100-request parallel burst passed in full; limiting only appeared on later bursts. It fires before auth, so it also slows key guessing, but do not rely on it for quotas. The `namespace_id` must be unique in your account; change it if it clashes. If the binding is removed, the check is skipped; if the limiter errors, requests are allowed (fail open).
- **Single shared key.** Bearer auth has no per-client identity. Rotate with `wrangler secret put`. OAuth is not implemented. MCP Inspector's CLI treats the 401 as an OAuth challenge and exits asking for interactive auth when given a wrong key; with the right key in a `headers` config it works.
- **Dependency pin.** `@modelcontextprotocol/server` is pinned to the exact version `agents` requires (2.4.0). Bump both together.
- **Not yet verified:** the Deploy to Cloudflare button end to end (needs a browser and GitHub sign-in), whether the button accepts the `ratelimits` binding, and cold-start cost (4 samples showed first requests no slower than warm ones, which is inconclusive).

## License

ISC
