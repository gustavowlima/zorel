import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import type { IncomingMessage } from "node:http"
import { defineConfig } from "vite"
import pkg from "./package.json" with { type: "json" }

// The browser build: relative paths (the app uses a hash router, so any folder or the engine's root can serve it);
// the engine serves `dist` (ZOREL_WEB_DIR).
// Dev in a browser: ZOREL_DEV_ENGINE=http://127.0.0.1:<port> sends the engine's routes to a server-mode engine (the page and
// the engine then share one origin, as in production); it needs ZOREL_WEB_DIR (any build) to take browser sign-ups. Unset, nothing is proxied.
// ZOREL_DEV_TOKEN (dev only): a local-mode engine's session token, added to proxied requests so a plain browser tab works.
const engine = process.env.ZOREL_DEV_ENGINE
const token = process.env.ZOREL_DEV_TOKEN
const headers = token ? { "x-zorel-token": token } : undefined
// The sign-in pages are this app's: only what they send goes to the engine.
const bypass = (req: IncomingMessage) => (req.method === "GET" && /^\/(login|join|reset)\b/.test(req.url ?? "") ? "/index.html" : undefined)
const proxied = engine
  ? Object.fromEntries(["/api", "/rpc", "/auth", "/login", "/join", "/reset"].map((path) => [path, { target: engine, ws: path === "/rpc" || path === "/api", headers, bypass }]))
  : undefined

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: "./",
  publicDir: "public",
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  server: { port: 1420, strictPort: true, proxy: proxied },
  build: { outDir: "dist", emptyOutDir: true }
})
