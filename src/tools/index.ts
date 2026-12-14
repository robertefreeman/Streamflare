import type { McpServer } from "@modelcontextprotocol/server";
import { registerWeatherTools } from "./weather.js";

/**
 * Tool registry. Add a module under src/tools/ and list it here.
 * Order is fixed so `tools/list` is deterministic (spec SHOULD; helps client and LLM prompt caching).
 */
const registrars: Array<(server: McpServer, env: Env, ctx?: ExecutionContext) => void> = [registerWeatherTools];

export function registerAllTools(server: McpServer, env: Env, ctx?: ExecutionContext): void {
  for (const register of registrars) register(server, env, ctx);
}
