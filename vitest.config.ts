import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        // Deterministic test secrets: never depend on a developer's local .dev.vars.
        bindings: { MCP_API_KEY: "test-key-0123456789", MCP_AUTH: "bearer" },
      },
    }),
  ],
  test: {
    include: ["test/**/*.test.ts"],
  },
});
