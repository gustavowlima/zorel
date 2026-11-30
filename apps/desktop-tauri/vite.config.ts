import { renameSync } from "node:fs"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"
import pkg from "./package.json" with { type: "json" }

// Tauri serves the build from disk and, in development, loads this dev server (src-tauri/tauri.conf.json).
// `vite build --mode web` builds the browser's entry (index.web.html) into dist-web as index.html, with relative paths
// (the app uses a hash router, so any folder or the engine's root can serve it).
export default defineConfig(({ mode }) => {
  const web = mode === "web"
  return {
    plugins: [
      react(),
      ...(web
        ? [
            {
              name: "web-index",
              // The page is built under its input name; the engine serves index.html.
              closeBundle() {
                renameSync("dist-web/index.web.html", "dist-web/index.html")
              }
            }
          ]
        : [])
    ],
    clearScreen: false,
    base: web ? "./" : "/",
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    build: web ? { outDir: "dist-web", emptyOutDir: true, rollupOptions: { input: "index.web.html" } } : undefined,
    server: { port: 1420, strictPort: true },
    test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"] }
  }
})
