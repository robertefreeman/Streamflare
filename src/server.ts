import { McpServer } from "@modelcontextprotocol/server";
import { registerAllTools } from "./tools/index.js";

/**
 * Server factory. The stateless handler calls this once per request, so keep it cheap:
 * no I/O, no global server instance.
 */
export function createServer(env: Env, ctx?: ExecutionContext): McpServer {
  const server = new McpServer(
    { name: env.MCP_SERVER_NAME, version: env.MCP_SERVER_VERSION },
    {
      // Tool list is static per deploy: let clients and shared caches reuse it for 10 minutes.
      cacheHints: {
        "server/discover": { ttlMs: 600_000, cacheScope: "public" },
        "tools/list": { ttlMs: 600_000, cacheScope: "public" },
      },
    },
  );
  registerAllTools(server, env, ctx);
  return server;
}
