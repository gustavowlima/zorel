import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import pkg from "./package.json" with { type: "json" }

// The browser build: relative paths (the app uses a hash router, so any folder or the engine's root can serve it);
// the engine serves `dist` (ZOREL_WEB_DIR).
export default defineConfig({
  plugins: [react()],
  base: "./",
  publicDir: "../../packages/app/public",
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { outDir: "dist", emptyOutDir: true }
})
