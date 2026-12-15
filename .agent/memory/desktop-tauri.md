# desktop-tauri
keywords: tauri, react, desktop-tauri, spec 036, migration, packages/client, packages/ui, tokens.css, engine_request, engine_stream, FlowCanvas, react flow, xyflow, transport, platform, ipc, hash router, apps/desktop, apps/web, build:web, ZOREL_WEB_DIR, desktop:check, cleanup, gpui removed
status: active
updated: 2026-12-07

## current

- The desktop is Tauri 2 + React 19 (spec 036, approved 2026-11-30; the phase 0 spikes gate was waived by the owner). The GPUI client and the crates only it used were deleted on 2026-11-30 (cleanup, spec 036 phase 4b). History of that client: desktop.md (deprecated).
- Layout now (final, 2026-11-30): `apps/web` (`@zorel/web`) is THE APPLICATION: all the React UI (`src/screens`, `shell`, `state`, `components`, `platform`), `DESIGN.md`, `PRODUCT.md`, `public/brand`, Vitest; its entry (`src/main.tsx`) chooses the platform at startup (with `__TAURI_INTERNALS__` it dynamically loads `src/platform/tauri.ts`, the only file allowed to import `@tauri-apps/api`; otherwise the web platform); `bun run build:web` writes `apps/web/dist`, which the Tauri window loads (`frontendDist`) and the engine serves to browsers with `ZOREL_WEB_DIR=apps/web/dist`; the dev server is on port 1420 (`devUrl`). `apps/desktop` is ONLY the Rust shell (`src-tauri` + a `package.json` with the tauri CLI); no UI code there. `packages/client` (`@zorel/client`), `packages/ui` (`@zorel/ui`). `crates/zorel-wire` is the only crate left (the shell uses it). Root Cargo workspace members: `crates/zorel-wire` and `apps/desktop/src-tauri`. `apps/desktop/AGENTS.md` is the short guide for the next agent.
- Removed in the cleanup: `apps/desktop-tauri` (renamed to `apps/desktop`), `packages/app` (the UI, folded into `apps/web` the same day) and the thin entry in `apps/desktop/src` (`main.tsx`, `platform-tauri.ts`, now `apps/web/src/platform/tauri.ts`), the GPUI app, `crates/flow-canvas`, `zorel-model`, `zorel-reactive`, `zorel-markdown`, `vendor/gpui-tray`, the gpui-kit skills in `.claude/skills`, the Velopack release job in `ci.yml`, and the root scripts `check:native-ui`, `i18n:native`, `native:*`, `desktop:package`, `check:i18n`.
- Root scripts: `dev` (Tauri app), `dev:web`, `build:web`, `test` (server, mobile, relay, contracts, i18n, client, ui, scripts), `test:app` (vitest in apps/web), `check:app` (`bun check -p` on web, client, ui), `desktop:check` (the whole gate: cargo fmt, clippy, test, check:app, test:app, build:web), `desktop:build`. CI: `.github/workflows/desktop.yml` runs `desktop:check` on macOS, Windows and Linux.
- D9: the page cannot talk to the engine: the engine takes only its own secret in the `x-zorel-token` header and an `Origin` that matches its host, and a browser cannot put a header on a WebSocket. The Rust shell (`src-tauri/src/engine.rs`) holds the secret and speaks to the engine with `zorel-wire`; the page asks it over IPC (`engine_request`, `engine_rpc`, `engine_stream` + `engine_stop`, `engine_socket_open/send/close`). The shell starts the local engine (`engine_process.rs`) and hands it the secret on stdin.
- D10: `Transport` (the engine) and `Platform` (`call`, `openChannel`, `supports(feature)`) are the only doors between the UI and a shell. `setPlatform(tauriPlatform)` in apps/desktop, `setPlatform(createWebPlatform())` in apps/web. Data flow: desktop page -> IPC -> Rust shell -> zorel-wire -> engine; web browser -> cookie session -> engine (spec 037: server mode only; desktop mode keeps the header secret).
- `packages/client`: `Transport` (request, rpc, stream), `createClient`, `createEngine`. Effect lives only there (D5); components get Promises. `RPC_TAGS` here and `TAGS` in `engine.rs` are kept equal to `ZorelRpc` in `packages/contracts/src/events.ts` by tests.
- `packages/ui/src/tokens.css` is the source of the design tokens (dark only); it came from the GPUI `tokens.rs`, which is gone, and the old `bun run tokens` step no longer applies. `design-sync.json` (root) records the Doop canvas sync.
- Flow canvas: React Flow behind `FlowCanvas` (D8); screens never import `@xyflow/react`. It shows a "React Flow" attribution (owner decision O6 open). In 13.0.3 dark mode is the class `dark`, not a `colorMode` prop.
- Texts come from `@zorel/i18n` (`t()` with typed keys) or a screen's `messages.ts`.
- Type-check with `bun check -p <tsconfig>` (never `tsc`); tsconfigs that reach `@zorel/contracts` need `allowImportingTsExtensions`.
- Running: a dev engine uses `~/.zorel` and the signed-in Claude CLI unless `ZOREL_HOME` is set; to use an engine already up set `ZOREL_ENGINE_URL` and `ZOREL_ENGINE_TOKEN`. Tests must not reach a signed-in provider.
- File and folder names in `apps/desktop`, `apps/web`, `packages/client` and `packages/ui` are kebab-case (owner rule, 2026-11-30); identifiers inside keep their usual case.
- Chat side panels live in `apps/web/src/screens/chat/panels` (export `Panels`, `PinnedTabs`, `ChatProcesses`, `MemberPicker`); shell and browser sockets go through the bridge in `screens/terminal/socket.ts`.
- Long lists use `components/virtual-rows.tsx` (`VirtualRows`, LegendList): plain up to 40 rows, windowed above, keyed, follows the nearest scrolling ancestor via `scrollElement` state (the window when none scrolls; or itself with `own`). LegendList draws divs only, so a windowed `list` is `role=list` > `role=listitem` (not ul/li) and rows are no longer siblings: CSS that used `+` between rows (inbox hairlines, `.rt-item`) also targets `[data-index]:not([data-index="0"])`. Test with `components/virtual-test-layout.ts` (`fakeViewport`).
- Chat: other people's messages (shared channel), the Builder's "Edit first" and agent copies live in `screens/chat` (`people.ts`, `rows/proposal-editor.tsx`, `copies.tsx`); attachment bytes need the shell commands `engine_download` and `open_attachment`.
- Release policy (owner, 2026-11-30): releases are UNSIGNED, no code-signing certificates for now. macOS gets an ad-hoc signature (`signingIdentity "-"`, runs on Apple Silicon; Gatekeeper still warns: right-click > Open, or `xattr -dr com.apple.quarantine <app>`), Windows shows SmartScreen, Linux needs nothing. The Tauri updater (a free minisign key from `tauri signer generate`) is separate, optional and later: with no feed the app answers `noFeed` and updates are manual. The owner's assistant owns the unsigned release job in `ci.yml`, bundling in `tauri.conf.json` and the icons.
- Not done yet (spec 036 phase 4b): the optional updater key and feed, Windows and Linux validation of the screens, `cargo deny` on the new tree, the brand assets replacing the letter tiles (`apps/web/public/brand`), and a mechanical check for tokens and scales in apps/web (the old ratchets are gone).

## avoid

- Importing `effect` or `@zorel/contracts` in a component: add a typed call to `createEngine` instead. Importing `@tauri-apps/*` anywhere but `apps/desktop`.
- Putting the engine's secret in JavaScript or loosening the engine's origin rule to let the page call it.
- Looking for GPUI, `zorel-model`, `flow-canvas` or `tokens.rs`: they are deleted; read desktop.md only as history.
- Confusing the new `apps/web` (the React application) with the old web app of the same name, deleted on 2026-11-17 (web.md).

## packaged engine (2026-11-30)

- `bun run desktop:build` runs `apps/desktop/scripts/stage-engine.ts` (compiled server, migrations, playwright-core, onnxruntime-node, licenses into `src-tauri/engine`, git-ignored) and `tauri build` bundles it as the `engine` resource (set on the build command, not in tauri.conf.json: `tauri dev` has no staged folder). `Launch::packaged` looks in `Contents/Resources/engine` (macOS), beside the executable (Windows, AppImage) and `../lib/Zorel/engine` (deb). Verified on macOS only: the staged server starts from inside the .app; the Windows and Linux layouts are untested.
- `ci.yml` job `desktop-release` (tags `v*`) builds the unsigned bundles on three systems and uploads them to the release.

## project page and first run (2026-11-30)

- A project's Overview groups its chats by what they need (`groupChats` in `screens/projects/rules.ts`: needs you, working, earlier); the header says how many wait. The page has a Memory tab (facts with scope `project:<id>`) and a 30-day usage block (`usageOf`, from `engine.usage.days()`).
- The first run's "Start" opens Home with `?agent=<id>&draft=<the person's wish>`: Home puts it in the box unsent and drops the param. The scan step says when no AI is connected (continuing is allowed).
- Not done: pausing a project (needs an engine field and scheduler/runtime checks), importing an agent from the first run, a 4-step first run.

## security hardening (2026-12-07)
- `tauri.conf.json` has a real CSP (`csp` and `devCsp`): the page talks to the engine only through `invoke` (ipc: / http://ipc.localhost), so `connect-src` names only those (dev adds the vite server and its ws); scripts self only, styles allow inline (React style attributes), images/media self + data + blob + asset, no frames/objects. If a feature needs a new origin, add it there on purpose.
- `open_attachment` (engine_bridge.rs) uses an ALLOWLIST of passive types (`is_passive`: pictures, sound, video, pdf, text/data, docx/xlsx/pptx/odf), never a denylist of what runs.
