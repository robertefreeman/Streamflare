import { createMcpHandler } from "agents/mcp/server";
import { authenticate } from "./auth.js";
import { createServer } from "./server.js";

/** Split a comma-separated var into a list; empty or unset yields undefined (use handler defaults). */
function list(value: string | undefined): string[] | undefined {
  const items = (value ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return items.length ? items : undefined;
}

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

    if (url.pathname !== "/mcp") {
      return new Response("Not Found", { status: 404 });
    }

    // CORS preflight carries no credentials; the handler answers it.
    if (request.method !== "OPTIONS") {
      const auth = await authenticate(request, env);
      if (!auth.ok) return auth.response;
    }

    const handler = createMcpHandler(() => createServer(env, ctx), {
      route: "/mcp",
      allowedHostnames: list(env.ALLOWED_HOSTNAMES),
      allowedOriginHostnames: list(env.ALLOWED_ORIGIN_HOSTNAMES),
      corsOptions: env.CORS_ORIGIN ? { origin: env.CORS_ORIGIN } : undefined,
      // Log the message only: never the request, headers, or auth props.
      onerror: (error) => console.error("mcp handler error:", error.message),
    });

    try {
      return await handler(request, env, ctx);
    } catch (error) {
      console.error("unhandled error:", error instanceof Error ? error.message : "unknown");
      return Response.json({ error: "internal_error" }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;
