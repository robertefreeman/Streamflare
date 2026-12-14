import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.js";

// NOTE: no authentication yet (Phase 2). Do not deploy publicly before bearer auth lands.

// The default export must stay a plain object: Wrangler treats a function default export
// as a WorkerEntrypoint class, so never export the handler itself.
export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/") {
      return Response.json({
        name: env.MCP_SERVER_NAME,
        version: env.MCP_SERVER_VERSION,
        endpoint: "/mcp",
      });
    }

    return createMcpHandler(() => createServer(env), { route: "/mcp" })(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
