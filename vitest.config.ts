import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Existing suites exercise demo playback and simulated votes, which live in test/demo mode.
    env: { SONGRATE_DEMO_MODE: "1" },
  },
});
