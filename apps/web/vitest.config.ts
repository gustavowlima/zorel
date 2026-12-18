import react from "@vitejs/plugin-react"
import { configDefaults, defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react()],
  // The suite runs 200+ jsdom files in parallel; the default 5 s timeout failed different files on each run under load.
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    testTimeout: 30_000,
    // Timing budgets (*.perf.test.*) run on demand through vitest.perf.config.ts, never in the default lane.
    exclude: [...configDefaults.exclude, "**/*.perf.test.*"]
  }
})
