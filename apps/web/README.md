# apps/web

`@zorel/web`: the Zorel application. All the React UI lives here (`src/screens`, `shell`, `state`, `components`,
`platform`), with the design rules in `DESIGN.md` and `PRODUCT.md`. It is built on `@zorel/ui` (tokens and React Aria
components) and `@zorel/client` (the engine's typed calls). Agent rules: `apps/desktop/AGENTS.md` (they apply to this app).

## Commands (from the repository root)

| Command | What it does |
|---|---|
| `bun run dev:web` | Vite dev server on port 1420 (needs an engine; in a browser, one in server mode, see `docs/server.md`) |
| `bun run build:web` | Production build into `apps/web/dist` |
| `bun run test:app` | Vitest |
| `bun run check:app` | Type-check web, client and ui (`bun check -p`, never `tsc`) |

## One build, two shells

The entry (`src/main.tsx`) chooses the platform at startup. Inside Tauri (`__TAURI_INTERNALS__` present) it dynamically
loads `src/platform/tauri.ts`, the only file allowed to import `@tauri-apps/api` (a test enforces it); otherwise it uses
the web platform (`src/platform/web.ts`).

- **Desktop:** the Tauri window in `apps/desktop` loads `apps/web/dist` (in development, the dev server on port 1420,
  started by `bun run dev` from the root). The page asks the Rust shell over IPC; the shell holds the engine's secret.
- **Browser:** an engine in server mode serves the same build when `ZOREL_WEB_DIR=apps/web/dist` (the folder must hold
  `index.html`; set but wrong, the engine refuses to start). Sign-in is a cookie session. See `docs/server.md`.
