import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"

export default defineConfig({
  plugins: [react()],
  // The suite runs 200+ jsdom files in parallel; the default 5 s timeout failed different files on each run under load.
  test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"], testTimeout: 30_000, hookTimeout: 30_000 }
})
