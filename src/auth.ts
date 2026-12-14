/**
 * Bearer-token authentication for the MCP endpoint.
 *
 * Fail-closed: auth is required unless MCP_AUTH is exactly "none" (local dev only).
 * If auth is required but the MCP_API_KEY secret is missing, every request is rejected.
 */

const encoder = new TextEncoder();

/** Keys shorter than this, or equal to a known placeholder, are treated as unconfigured. */
const MIN_KEY_LENGTH = 16;
const PLACEHOLDER_KEYS = new Set(["replace-me", "changeme", "change-me", "your_secure_api_key_here", "my-secret"]);

function isUsableKey(key: string | undefined): key is string {
  return !!key && key.length >= MIN_KEY_LENGTH && !PLACEHOLDER_KEYS.has(key.toLowerCase());
}

async function digest(value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", encoder.encode(value));
}

/** Constant-time string equality: compare fixed-length SHA-256 digests, so length is not leaked. */
async function safeEqual(a: string, b: string): Promise<boolean> {
  const [da, db] = await Promise.all([digest(a), digest(b)]);
  return crypto.subtle.timingSafeEqual(da, db);
}

function extractBearer(request: Request): string | null {
  const header = request.headers.get("Authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

export type AuthResult = { ok: true } | { ok: false; response: Response };

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });

export async function authenticate(request: Request, env: Env): Promise<AuthResult> {
  if (env.MCP_AUTH === "none") return { ok: true };

  if (!isUsableKey(env.MCP_API_KEY)) {
    // Misconfiguration must never open the endpoint. Do not echo details (or the key) to the client or logs.
    console.error(`auth: MCP_API_KEY is missing, a placeholder, or shorter than ${MIN_KEY_LENGTH} characters; rejecting request`);
    return { ok: false, response: json(500, { error: "server_misconfigured" }) };
  }

  const token = extractBearer(request);
  if (token && (await safeEqual(token, env.MCP_API_KEY))) return { ok: true };

  return {
    ok: false,
    response: json(
      401,
      { error: "unauthorized" },
      { "WWW-Authenticate": token ? 'Bearer realm="streamflare", error="invalid_token"' : 'Bearer realm="streamflare"' },
    ),
  };
}
