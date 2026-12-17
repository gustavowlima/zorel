# 036 — Desktop migration: Tauri shell and React UI

status: approved (2026-11-30) · phases 1 to 4b cleanup done in the tree (2026-11-30: the GPUI client and its crates are deleted); the Tauri release, Windows/Linux validation and the install flow are open (see Phase 4b, "What is left") · was: phase 1 in progress · phase 0 gate waived by the owner (S3 and S4 done, S1, S2, S5 not run)

Owner approved the spec on 2026-11-30 without changing the defaults: O1 Effect in the protocol layer only, O3 GPUI
ships until parity, O5 macOS required at cutover (Windows and Linux checked in S2). O2 (Velopack installs) and O4
(timeline, team) remain open.

The desktop moves from the native GPUI client (`apps/desktop`, `crates/`) to a Tauri 2 shell with a React UI. The engine
(`apps/server`) and the contract (`packages/contracts`) do not change. The mobile app stays Expo (React Native) and is not
migrated. This spec supersedes the GPUI direction recorded on 2026-11-16 (`specs/022-native-client/`).

## Context

- The GPUI desktop is about 101 thousand lines of Rust. About 93 thousand are interface: `ui/` (17 thousand) and
  `screens/` (76 thousand). `shell/` is 2.4 thousand lines. 72 test files use the GPUI harness.
- The pure crates are about 19 thousand lines and do not depend on GPUI: `zorel-model` (9.7k), `zorel-markdown` (3.4k),
  `flow-canvas` core (3.5k, its drawing is GPUI), `zorel-wire` (1.7k), `zorel-reactive` (0.5k).
- Versions checked on 2026-11-30 from GitHub releases: Tauri 2.13.0 (2026-11-28), Electron 45.5.0 (2026-11-24),
  Electrobun 2.0.7 (2026-11-20, betas of 2.0.8 open).
- React 19.3.1 and Solid 2.0.4 (stable since 2026-11-16). Solid was measured against React in headless Chromium
  (CPU and JS heap, 1,000 rows at 10 Hz): equal when every row changes, 15–50% less CPU and about 40% less heap after GC
  when one row changes. The difference is modest and the ecosystem favours React.
- The removed `apps/web` was React 19 with react-markdown and Vite 8. The design system (`apps/desktop/DESIGN.md`)
  already describes behaviour that comes from React Aria (keyboard, focus, accessible tree).
- agentes.chat (open source, same domain) ships its desktop as Tauri 2 with React 19 and Vite 8.

## Decisions

- **D1 Shell: Tauri 2.** Uses the system WebView (WebKit on macOS, WebView2 on Windows, WebKitGTK on Linux). Electron was
  set aside for size and memory; Electrobun for its young 2.x line. Revisit if the spikes in phase 0 fail.
- **D2 UI: React 19 + Vite 8 + TypeScript.** Components on React Aria; visual source is the Doop prototype and
  `DESIGN.md` / `PRODUCT.md`; the prototype wins where they differ (as today).
- **D3 Engine and contract unchanged.** The client consumes `packages/contracts` types. Engine changes only if a screen
  cannot be built without one, and each one is a separate spec.
- **D4 Rust crates leave the UI path.** Each module of `zorel-model` is either ported to TypeScript with its Rust tests
  translated, or kept as WASM if the spike shows the port is costly. `zorel-reactive` is replaced by React state.
  `zorel-markdown` is replaced by `react-markdown` plus a streaming block reader (spike S5). `flow-canvas` is rebuilt
  on a canvas in React (spike S4). Rust code stays only where it is the shell's job.
- **D5 Effect (`effect` 4.x) only in the client protocol layer.** The engine and its RPC already use Effect. The React
  client may use Effect for RPC, streams and typed errors in one module (`packages/client`). Components do not import
  Effect. Owner decision still open (O1).
- **D6 GPUI ships until parity.** The GPUI app keeps its release channel until the parity gate (phase 4) passes. The
  Tauri build runs on its own channel in the meantime.
- **D7 Updates.** Velopack (the GPUI updater) is replaced by the Tauri updater. Installs made with Velopack need a
  bridge or a one-time reinstall (open question O2).

- **D8 Flow canvas: React Flow (`@xyflow/react`, MIT), behind our own `FlowCanvas` wrapper (2026-11-30).** Nodes are
  DOM, edges are SVG, so rich nodes (fields, menus, states) keep focus and accessibility. Screens never import the
  library directly, so it can be replaced. It shows a small "React Flow" attribution by default; hiding it is meant for
  Pro subscribers (the library is MIT, the maintainers ask for the subscription). Plan B if S1 shows the DOM too slow on
  a real WebView, or if a whiteboard (collaborative) screen is added: a canvas on Konva or PixiJS with our own document
  model, or an off-the-shelf whiteboard library (watermark or paid key). Not needed now: the routines editor has tens to hundreds of nodes, and S4
  held 2,000 nodes under 5 ms in DOM.

- **D10 One UI, two shells (proposed 2026-11-30, owner question "desktop and web, the desktop using the web"; as built, the one UI lives in `apps/web` and the Tauri shell in `apps/desktop` only loads its build).** The React app is
  platform-agnostic: it talks to the world through two small interfaces, a `Transport` (the engine: IPC in Tauri, fetch and
  WebSocket in a browser) and a `Platform` (what only a shell can do: open a link, pick a folder, notify, upload, sockets, update).
  The Tauri shell supplies both from Rust; a web build supplies them from the browser (`window.open`, `<input type=file>`, the
  Notification API; no tray, no updater). Today the screens already reach those abilities only through a few seam files
  (`settings/shell.ts`, `sections-b/shell.ts`, `agenda/external.ts`, `terminal/socket.ts`, `composer/upload.ts`, `tauri-transport.ts`), so
  the split is a move plus two interfaces, planned after phase 2 settles. **Blocked by an engine decision:** the engine serves no UI
  and has no browser login by owner decision (spec 022 D11, 2026-11-17: the desktop's header secret is the one credential, and the
  `Origin` must match). A web build needs the engine to (a) serve the static build in server mode (the removed `ZOREL_WEB_DIR` path or a
  separate static host), and (b) accept a browser's credential: a cookie, or the team server's device-signed session with the token
  also accepted on the WebSocket upgrade (a browser cannot set a header there), plus an `Origin` allow-list. **Owner approved on 2026-11-30:** D11 is reversed for server
  mode only (browser credential, static build, Origin allow-list); desktop mode keeps the header secret. Details in `specs/037-web-access/spec.md`.

## Phases

### Phase 0 — spikes and gates (no product code)

- **S1 Shell:** a Tauri 2.13 window with React that connects to a running engine, lists agents and streams one chat.
  Measure cold start, idle memory and CPU on macOS, and the same figures for the GPUI release build as the baseline.
- **S2 WebView coverage:** the S1 window on Windows x64 and Linux x64 (WebKitGTK). Record font, scroll and focus
  differences.
- **S3 Port cost:** for `zorel-model`, list each module, its tests and its size. Estimate the TypeScript port per module
  against the WASM option. Output: a table.
- **S4 Flow canvas:** React canvas with 500 and 2,000 nodes and edges: pan, zoom, drag. Measure frame time.
- **S5 Chat streaming:** a virtualized transcript with a growing Markdown reply (react-markdown with a streaming block
  reader). Measure frames during streaming and scroll.

Gate (waived by the owner on 2026-11-30: "não precisa renderizar, é só migrar"; S1, S2 and S5 are not run, and
performance is checked on the real build in phase 4): S1 and S4 meet the budgets set from the GPUI baseline, S2 has no blocking defect, and S3 shows a port
cost the owner accepts. Otherwise the spec is reopened.

### Phase 1 — foundation

Progress (2026-11-30):

- `apps/desktop-tauri` (Vite 8, React 19.3.1, TypeScript, Vitest; `src-tauri` on Tauri 2.13). The folder is renamed to
  `apps/desktop` at cutover (D6). Its frontend builds, 5 tests pass, `bun check` is clean; the Rust side compiles and its
  test passes. Nothing was run in a window (owner: no rendering).
- **D9 (found while building the client): the page cannot talk to the engine.** The engine accepts only its own secret in
  the `x-zorel-token` header and, when there is an `Origin`, only one that matches its host; a browser cannot put a header
  on a WebSocket. So the Rust shell holds the secret and speaks to the engine with `zorel-wire` (`src-tauri/src/engine.rs`:
  `engine_request`, `engine_rpc`, `engine_stream`, `engine_stop`); the page asks it over IPC. This keeps `zorel-wire` in use
  and the secret out of JavaScript. A browser build (phase 5) needs its own transport and auth path.
- `packages/client`: `Transport` (request, rpc, stream), `createClient` and `createEngine` (Effect Schema decoding of the
  contract's types; components get Promises, never Effect, D5), 5 tests including one that keeps `RPC_TAGS` equal to the
  contract's `ZorelRpc`. The Rust side has the same drift test for its tag list.
- `packages/ui`: `tokens.css` (96 variables, dark) generated from `apps/desktop/src/theme/tokens.rs` by `bun run tokens`,
  with a test that fails when the file is stale.
- App: hash router, `FlowCanvas` wrapper over React Flow (D8), a home screen that reads the agents through the client.
- Not yet: starting the engine from the shell (phase 3; for now `ZOREL_ENGINE_URL` and `ZOREL_ENGINE_TOKEN`), components
  on React Aria, i18n wiring, the ratchet replacing `check-native-ui`, a CI job for the new app.

- Monorepo packages: `packages/client` (contract types, HTTP, WebSocket, RPC), `packages/ui` (design tokens from
  `DESIGN.md`, React Aria components), `packages/i18n` (already TypeScript; reused).
- App shell `apps/desktop` on Tauri 2 with React, Vite 8, React Router, a state layer that is plain React plus selectors.
- Test harness: Vitest with Testing Library, and an end-to-end run against a real engine in a temporary `ZOREL_HOME`
  (the same rule as `tests/rpc_live.rs`: it may reach a signed-in provider, so it runs knowingly).
- Replace the GPUI ratchets (`check-native-ui`, `ui-baseline.json`) with the equivalent for the new UI.

### Phase 2 — screens, in parity order

Each screen has a parity checklist written from its GPUI tests and `DESIGN.md`, reviewed before the screen is marked done.

1. Chat: streaming reply, steps, trace overlay, Continue card, composer, attachments.
2. Inbox / Home and Tasks: list and board (horizontal columns, vertical scroll per column), drag between states.
3. Agenda and Routines (flow editor on `packages/ui` canvas).
4. Agents, Projects, Memory.
5. Settings (all sections), Browser panel, Terminal.

### Phase 3 — shell integration

Tray, menus, notifications, login item, single instance, URL scheme, updater, and workspaces (one engine per place).
Each item has a mapping from its GPUI module (`apps/desktop/src/shell/`) to a Tauri plugin or a Rust command.

### Phase 4 — parity gate and cutover

- Every checklist item passes on macOS; Windows and Linux pass the screens they were checked on in S2.
- Performance budgets from the GPUI baseline are not exceeded (cold start, idle CPU and memory, chat and flow frames).
- `scripts/release-local.sh` produces the Tauri build; the GPUI release stops only after the owner approves the cutover.
- The GPUI crates leave the desktop build; `crates/flow-canvas` and `zorel-reactive` are archived.

### Phase 4b — GPUI cleanup (only after the owner approves the cutover)

Status (2026-11-30): the cleanup was done in one pass, before a Tauri build had shipped through the updater, so item 1 below was not followed. Each item carries its status; "What is left" follows the list.

Ordered so the repository builds after every step; nothing is deleted before the new app has shipped on the release channel.

1. **Ship first:** the Tauri build passes the parity gate and has been released through the updater; the Velopack feed keeps serving the last GPUI
   release for one cycle so installed GPUI apps can update (O2: they need a reinstall or a bridge release, since Velopack and the Tauri updater differ).
   **Status: not followed.** The tree was cleaned first; no Tauri release exists yet. Whether the Velopack feed on R2 still serves the last GPUI release was not checked; O2 (what happens to installed GPUI apps) is still open.
2. **Rename:** `apps/desktop-tauri` becomes `apps/desktop` (update `tauri.conf.json` paths, the workspace excludes, docs, memory).
   **Done.** `apps/desktop` is the Tauri shell. On the same day the UI took two forms: first `packages/app` (`@zorel/app`) with a thin entry in `apps/desktop` and a browser entry in `apps/web`; then everything was folded into `apps/web` (`@zorel/web`), which is now the application (screens, shell, state, components, platform, `DESIGN.md`, `PRODUCT.md`, Vitest) and `packages/app` was removed. Its entry picks the platform at startup (`__TAURI_INTERNALS__` present: it dynamically loads `src/platform/tauri.ts`, the only file allowed to import `@tauri-apps/api`; otherwise the web platform). `apps/desktop` is only the Rust shell plus a `package.json` with the Tauri CLI: the window loads `apps/web/dist` (development: the web dev server on port 1420). This mirrors the layout of the agentes-chat project (`apps/web` the product UI, `apps/desktop` the Tauri shell).
3. **Delete the GPUI app and the crates only it used:** the old `apps/desktop` (Rust UI, assets, locales JSON, `scripts/visual`, `DESIGN.md` moves to
   `apps/desktop/docs` or `docs/`), `crates/flow-canvas`, `crates/zorel-reactive`, `crates/zorel-markdown`, `crates/zorel-model` (its rules were ported to
   TypeScript; delete it only after the ports' tests are the sole record) and `vendor/gpui-tray`.
   **Done** (including the gpui-kit skills in `.claude/skills`). `crates/zorel-model` was deleted; the ports' tests are the record.
4. **Keep:** `crates/zorel-wire` (the Tauri shell uses it: HTTP, RPC, sockets, device sessions, keychain) and `packages/contracts/schema/wire.json` generation (it
   feeds `zorel-wire`'s build).
   **Done.** `crates/zorel-wire` stays; `bun run schema` still generates the schema.
5. **Root Cargo workspace:** members become `crates/zorel-wire` and the new `apps/desktop/src-tauri` (drop the `exclude` workaround); remove `deny.toml`
   entries and the `gpui` pins; run `cargo deny` and `cargo machete` on what is left.
   **Mostly done.** Members are `crates/zorel-wire` and `apps/desktop/src-tauri`, no `exclude`. `apps/desktop/deny.toml` was deleted with the app and no new one exists, so `cargo deny` and `cargo machete` have not run on the new tree (left).
6. **Scripts and the root `package.json`:** remove `check:native-ui`, `i18n:native`, `native:dev`, `native:hot`, `desktop:check`, `desktop:build`,
   `desktop:package`, `scripts/check-native-ui.ts`, `native-ui-scan*`, `export-i18n.ts`, `ui-baseline.json`, `ui-scales.json`; `dev` runs the Tauri app;
   add `desktop:check` for the new app (fmt, clippy, vitest, `bun check`, builds) and the ratchet that replaces `check-native-ui`.
   **Done except the ratchet.** The scripts are removed (`ui-baseline.json` too); `dev` runs the Tauri app; new scripts: `dev:web`, `build:web`, `test:app`, `check:app`, `desktop:check`, `desktop:build`. `check:app` now type-checks web, client and ui, and `desktop:check` no longer builds a separate desktop frontend. No check yet refuses literal colors or sizes in `apps/web` (left).
7. **CI and release:** `.github/workflows/desktop.yml` and the desktop part of `ci.yml` move to the Tauri build (macOS, Windows, Linux); `scripts/release-local.sh`
   and `apps/desktop/scripts/package.ts` (Velopack, `vpk`, `.pkg`, `.dmg`) are replaced by Tauri bundling with `createUpdaterArtifacts` and the signed
   `latest.json` feed; R2/Cloudflare layout is kept.
   **Partly done.** `desktop.yml` runs `desktop:check` on macOS, Windows and Linux; the Velopack `desktop-release` job is gone from `ci.yml`; `scripts/release-local.sh`, `apps/desktop/scripts/package.ts` and `install.sh` are deleted. **Owner decision (2026-11-30): releases are unsigned, there are no code-signing certificates for now.** macOS gets an ad-hoc signature (`signingIdentity "-"`, so Apple Silicon runs it; Gatekeeper still warns on a downloaded app), Windows shows SmartScreen, Linux needs nothing. An unsigned release job in `ci.yml`, bundling in `tauri.conf.json` and the icons are being added by the owner's assistant (not part of this documentation pass). The Tauri updater is separate (a free minisign key from `tauri signer generate`, not a certificate) and is not set up for now: with no feed the app answers `noFeed` and updates are manual.
8. **Docs and memory:** `docs/ARCHITECTURE.md`, `README.md`, `AGENTS.md` and `.agent/memory` (project, design-system, desktop, desktop-tauri, index, changelogs)
   stop describing GPUI; supersede `specs/019`, `022`, `029` with a note pointing here; remove the GPUI decisions from the user memory index.
   **Done in the repository** (ARCHITECTURE, README, CONTRIBUTING, NOTICE, CHANGELOG, `.agent/memory`, DESIGN.md, `apps/desktop/AGENTS.md`; specs 019, 022 and 029 carry a superseded banner). The user's own memory index is outside the repository and was not touched.
9. **Check:** a fresh clone builds and tests everything (`bun install`, `bun test`, `cargo test`, `bun run desktop:check`), and a search for `gpui` finds only
   history (specs, changelogs).
   **Not run.** A search for `gpui` still finds hits outside history: `crates/zorel-wire` (comments and a Cargo note), `apps/web/src` and `packages/ui/src` (comments that name the GPUI origin of a rule), and `CHANGELOG.md`/`NOTICE` entries kept on purpose.

#### What is left of phase 4b

- The unsigned Tauri release job in CI (in progress, owned by the owner's assistant): bundling, icons and the real identifier (it was `dev.zorel.app.next`). Code-signing certificates are not a blocker (none for now). Optional later: the updater key and feed (`plugins.updater.pubkey` and endpoints; keep the R2 layout).
- Windows and Linux: run the screens and the shell (tray, deep links, login item, updater) on both; CI only runs `desktop:check` there.
- The install flow: `install.sh` was deleted with the GPUI release; the site (`apps/site/index.html`, `README.md`, `INSTALL-FLOW.md`) and the README still describe a one-line install and need the Tauri equivalent.
- `cargo deny` (a new `deny.toml` for the two crates) and `cargo machete` on the new tree.
- Replace the letter tiles with the brand assets in `apps/web/public/brand` (connectors, providers, logo).
- A mechanical check for tokens and scales in `apps/web` (the ratchet that replaced nothing yet).
- Phase 4's performance budgets and `measurements.md` (not written), and O2 for installed GPUI apps.

### Phase 5 — web (planned with D10; needs the D11 decision)

The same React UI served as a web build, talking to the engine over the same contract. Needs the team-server auth path
already in the engine.

### Phase 6 — shared logic with mobile (optional)

Move the pure rules shared by desktop and mobile (for example `zorel-model` ports) to a package both use. The mobile
app stays Expo; only the logic is shared.

## Acceptance

- The desktop UI is React and Tauri in the release build; no GPUI dependency remains in `apps/desktop`.
- Every screen has a checklist, and every checklist item has a test or a recorded manual check.
- Performance is measured on release builds on each platform, and the results are in `specs/036-react-tauri-migration/measurements.md`.
- The engine and the contract are unchanged, or each change has its own spec.

## Not doing

- Rewriting the engine, changing the contract without its own spec, or migrating the mobile app's UI.
- Electron or Electrobun. Revisit only if S1 fails with Tauri.
- Solid. Measured but not chosen (ecosystem, and 2.0 is new).
- A visual redesign. The Doop prototype and `DESIGN.md` are the source.

## Open questions (owner)

- **O1 Effect in the client:** protocol layer only (default in D5), or none (reimplement the RPC envelope in TypeScript,
  as the Rust client does today)?
- **O2 Existing installs:** a one-time reinstall for Velopack users, or a bridge release that migrates them?
- **O3 Parallel release:** keep GPUI shipping until parity (default, D6), or cut over earlier?
- **O4 Timeline and team:** who owns phase 0 and phase 2?
- **O6 React Flow attribution:** keep the small "React Flow" label, or subscribe to Pro to hide it (D8)?
- **O5 Platforms:** Windows x64 and Linux x64 are in CI today. Are they required at cutover, or only macOS?
