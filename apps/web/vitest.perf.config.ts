import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

// Timing budgets only, one file at a time so nothing else competes for the CPU. Run on an idle machine: `bun run test:perf`.
export default defineConfig({
  plugins: [react()],
  test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"], testTimeout: 60_000, include: ["**/*.perf.test.*"], fileParallelism: false }
})
