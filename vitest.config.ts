import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "tools/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    testTimeout: 60_000,
    // Hooks migrate and close in-memory databases, which can pass the default 10 s on a busy machine.
    hookTimeout: 60_000,
  },
});
