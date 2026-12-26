# apps/desktop

The desktop shell: a Tauri 2 app that opens the React application in a window (spec 036, `specs/036-react-tauri-migration/`).
`apps/desktop` holds only the Rust shell and a `package.json` with the Tauri CLI; there is no UI code here. The GPUI client
that lived here was removed on 2026-11-30; its history is in specs 019, 022 and 029 and the changelogs.

## The pieces

| Piece | Where | What it is |
|---|---|---|
| Rust shell | `apps/desktop/src-tauri` | Window, tray, menus, notifications, login item, single instance, `zorel://` links, updater (see below), and the engine bridge. Starts the local engine (`apps/server`) as a child process and talks to it with `crates/zorel-wire`. |
| The application | `apps/web` (`@zorel/web`) | All the React UI: `src/screens`, `shell`, `state`, `components`, `platform`. Reads `apps/web/DESIGN.md` and `PRODUCT.md` before any visual change. Built on `@zorel/ui` (tokens in `packages/ui/src/tokens.css`, React Aria components) and `@zorel/client` (the engine's typed calls). |

The Tauri window loads `apps/web/dist` (`frontendDist` in `tauri.conf.json`); in development it loads the web dev server on
port 1420 (`devUrl`). The web entry (`apps/web/src/main.tsx`) chooses the platform at startup: with `__TAURI_INTERNALS__`
present it dynamically loads `src/platform/tauri.ts`, otherwise the web platform. The same build is served to browsers by the
engine in server mode (`ZOREL_WEB_DIR=apps/web/dist`). Data flow:

- Desktop: page -> IPC (`engine_request`, `engine_rpc`, `engine_stream`, `engine_socket_*`) -> Rust shell -> `crates/zorel-wire` -> engine.
- Web: browser -> cookie session (fetch and a WebSocket to `/rpc`) -> engine.

History: until 2026-11-30 the layout was `apps/desktop` (shell plus a thin entry), `packages/app` (the UI) and `apps/web`
(the browser entry). The UI and the entry were folded into `apps/web` the same day, and `packages/app` was removed.

## Decisions to keep

- **D9: the page cannot hold the engine secret or a socket. The Rust shell does.** The engine takes only its own secret in
  the `x-zorel-token` header and an `Origin` that matches its host, and a browser cannot set a header on a WebSocket. So the
  secret stays in Rust (handed to the engine on stdin, never in the environment) and the page only asks over IPC. Never
  put the secret in JavaScript, and never loosen the engine's origin rule so the page can call it.
- **D10: one UI, two shells, through two interfaces.** `Transport` (the engine: `platformTransport` in `apps/web/src/platform-transport.ts`)
  and `Platform` (what only a shell can do: `call`, `openChannel`, `supports(feature)`; `apps/web/src/platform/types.ts`).
  Tauri supplies both from Rust; the web build supplies them from the browser. A screen asks `platform.supports(...)` and
  hides what the browser cannot do. `apps/web` never imports `@tauri-apps` outside `src/platform/tauri.ts`, the only file allowed to (a test enforces it, and the entry loads it with a dynamic import so a browser never downloads it). `apps/desktop` has no JavaScript of its own.

## Rules

These apply to the UI in `apps/web`.

- File names are kebab-case; identifiers keep their usual case.
- `effect` is used only in `packages/client`. Components get Promises, never Effect.
- Screens never import `@zorel/contracts` (take types from `@zorel/client`) or `@tauri-apps/*`. Tests enforce both.
- New user-facing text goes to the `@zorel/i18n` catalog (never edit `packages/i18n` unless the task is about it) or to the screen's own `messages.ts`. No literal text in JSX.
- Tests are Vitest with fakes (a fake `Transport`, a fake `Platform`); pure rules live in `*-rules.ts` files with their own tests. No test may reach a signed-in provider.
- Style comes from `packages/ui/src/tokens.css` and `@zorel/ui`; no literal colors or sizes in screens. There is no mechanical check for this yet, so review it by eye.
- Never commit secrets; an updater private key, if one is made later, lives only in the CI `release` environment.
- Validate input at the boundary: the shell's commands check their arguments (`os.rs` re-checks links before opening them), and the engine validates again.
- Rust: `cargo fmt`, `cargo clippy -- --deny warnings`, tests in the same file. Keep `RPC_TAGS` (`packages/client`) and `TAGS` (`engine.rs`) equal to the contract's `ZorelRpc`; tests fail when they drift.

## Commands (from the repository root)

| Command | What it does |
|---|---|
| `bun run dev` | The Tauri app in development (`cd apps/desktop && bun run dev`: the web dev server on port 1420, the shell starts the engine) |
| `bun run dev:web` / `bun run build:web` | The browser build (`apps/web`; output `apps/web/dist`) |
| `bun run test:app` | Vitest in `apps/web` |
| `bun run check:app` | `bun check -p` on web, client and ui (never `tsc` directly) |
| `bun run desktop:check` | The whole gate: fmt, clippy, cargo test, check:app, test:app, build:web. CI runs it on macOS, Windows and Linux (`.github/workflows/desktop.yml`) |
| `bun run desktop:build` | `tauri build` (builds `apps/web` first) |
| `bun run test` | Server, mobile, relay, contracts, i18n, client, ui and scripts |

## Safety when running

- A dev engine uses `~/.zorel` (your real data) and the signed-in Claude CLI unless `ZOREL_HOME` points elsewhere.
  Even with a temporary `ZOREL_HOME` the engine still reaches the CLI's sign-in: do not send test messages.
- To run against an engine already up, set `ZOREL_ENGINE_URL` and `ZOREL_ENGINE_TOKEN`.
- Releases are unsigned by owner decision (2026-11-30): no code-signing certificates for now (macOS gets an ad-hoc signature, Windows shows SmartScreen). Auto-update is separate: CI signs the files with the updater key (a free minisign key, not a certificate) and publishes `latest.json` with each release. The private key (no password) is a secret of the `release` environment (`TAURI_SIGNING_PRIVATE_KEY`), the public one its variable `ZOREL_UPDATE_PUBKEY`. Losing the private key means installed apps can never update again: keep a backup, never commit it. A build without the feed or the public key answers `noFeed`.

## Memory

Read `.agent/memory/index.md` first; this domain is `desktop-tauri.md`. `desktop.md` is the retired GPUI history.
