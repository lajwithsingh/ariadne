import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      include: ["src/core/**/*.ts"],
      reporter: ["text", "json-summary"],
      reportsDirectory: "build/coverage",
      thresholds: { lines: 90, branches: 90 },
    },
  },
});
