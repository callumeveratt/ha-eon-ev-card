import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    env: { TZ: "UTC" },
    coverage: {
      include: ["ha-eon-ev-card.js"],
      reporter: ["text"],
      thresholds: { lines: 90, functions: 90, branches: 80, statements: 90 },
    },
  },
});
