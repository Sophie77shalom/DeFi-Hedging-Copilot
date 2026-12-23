import { defineConfig } from "vitest/config";
import { resolve } from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@hedgecopilot/core": resolve(__dirname, "packages/core/src/index.ts"),
      "@hedgecopilot/ai": resolve(__dirname, "packages/ai/src/index.ts"),
      "@": resolve(__dirname, "apps/web/src"),
    },
  },
  test: {
    include: ["packages/*/tests/**/*.test.ts", "apps/web/tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 20000,
  },
});
