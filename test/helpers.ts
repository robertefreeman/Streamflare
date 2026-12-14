import { exports } from "cloudflare:workers";

export const API_KEY = "test-key-0123456789";
export const BASE = "https://streamflare.example.com";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": { name: "vitest", version: "0" },
};

export interface RpcOptions {
  /** Extra/override headers. Set a key to `null` to remove it. */
  headers?: Record<string, string | null>;
  auth?: boolean;
  name?: string;
}

/** Send a 2026-07-28 stateless JSON-RPC request to the Worker. */
export async function rpc(method: string, params: Record<string, unknown> = {}, opts: RpcOptions = {}) {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": "2026-07-28",
    "Mcp-Method": method,
  };
  if (opts.name) headers["Mcp-Name"] = opts.name;
  if (opts.auth !== false) headers.Authorization = `Bearer ${API_KEY}`;
  for (const [k, v] of Object.entries(opts.headers ?? {})) {
    if (v === null) delete headers[k];
    else headers[k] = v;
  }
  const res = await exports.default.fetch(`${BASE}/mcp`, {
    method: "POST",
    headers,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: { ...params, _meta: META } }),
  });
  const text = await res.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { res, status: res.status, json, text };
}

export const callTool = (name: string, args: Record<string, unknown>, opts: RpcOptions = {}) =>
  rpc("tools/call", { name, arguments: args }, { ...opts, name });

/** A fetch mock for NWS: returns JSON for matching URL substrings, 404 otherwise. */
export function nwsResponder(routes: Record<string, unknown | (() => Response)>) {
  return async (input: RequestInfo | URL): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    for (const [needle, body] of Object.entries(routes)) {
      if (url.includes(needle)) {
        return typeof body === "function"
          ? (body as () => Response)()
          : new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
      }
    }
    return new Response("not found", { status: 404 });
  };
}
