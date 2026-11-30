# desktop-tauri
keywords: tauri, react, desktop-tauri, spec 036, migration, packages/client, packages/ui, tokens.css, engine_request, engine_stream, FlowCanvas, react flow, xyflow, transport, ipc, hash router
status: active
updated: 2026-11-30

## current

- The desktop moves from GPUI to Tauri 2 + React 19 (spec 036, approved 2026-11-30; the phase 0 spikes gate was waived by the owner). The GPUI app (`apps/desktop`) ships until the parity gate; the new app is `apps/desktop-tauri` and is renamed to `apps/desktop` at cutover.
- The page cannot talk to the engine: the engine takes only its own secret in the `x-zorel-token` header and an `Origin` that matches its host, and a browser cannot put a header on a WebSocket. The Rust shell (`src-tauri/src/engine.rs`) holds the secret and speaks to the engine with `zorel-wire`; the page asks it over IPC (`engine_request`, `engine_rpc`, `engine_stream` + `engine_stop`).
- `packages/client`: `Transport` (request, rpc, stream), `createClient`, `createEngine`. Effect lives only there (D5); components get Promises. `RPC_TAGS` here and `TAGS` in `engine.rs` are kept equal to `ZorelRpc` in `packages/contracts/src/events.ts` by tests.
- `packages/ui/src/tokens.css` is generated from `apps/desktop/src/theme/tokens.rs` (`bun run tokens` in packages/ui); a test fails when it is stale. Dark only.
- Flow canvas: React Flow behind `FlowCanvas` (D8); screens never import `@xyflow/react`. It shows a "React Flow" attribution (owner decision O6 open). In 13.0.3 dark mode is the class `dark`, not a `colorMode` prop.
- Texts come from `@zorel/i18n` (`t()` with typed keys) directly; the Rust export step is not used by this app.
- Type-check with `bun check -p apps/desktop-tauri/tsconfig.json`; tsconfigs that reach `@zorel/contracts` need `allowImportingTsExtensions`.
- Until the shell starts the engine (phase 3), run it against an engine already up: `ZOREL_ENGINE_URL` and `ZOREL_ENGINE_TOKEN`. Tests must not reach a signed-in provider.

- File and folder names in `apps/desktop-tauri`, `packages/client` and `packages/ui` are kebab-case (owner rule, 2026-11-30); identifiers inside keep their usual case.
- Chat side panels live in `screens/chat/panels` (export `Panels`, `PinnedTabs`, `ChatProcesses`, `MemberPicker`); shell and browser sockets go through the bridge in `screens/terminal/socket.ts` (Tauri commands `engine_socket_open/send/close`, to be implemented in `src-tauri`).

- Web (D10, owner approved 2026-11-30): one UI with a `Transport` and a `Platform` interface; Tauri and a browser build each supply them. The engine's "no UI, no cookie login" rule (spec 022 D11) is reversed for SERVER MODE ONLY (spec 037); desktop mode keeps the header secret.
- Long lists use `components/virtual-rows.tsx` (`VirtualRows`, @tanstack/react-virtual): plain up to 40 rows, windowed above, keyed, follows the nearest scrolling ancestor (or itself with `own`). Test with `components/virtual-test-layout.ts` (`fakeViewport`).
- Chat: other people's messages (shared channel), the Builder's "Edit first" and agent copies live in `screens/chat` (`people.ts`, `rows/proposal-editor.tsx`, `copies.tsx`); attachment bytes need the shell commands `engine_download` and `open_attachment`.

## avoid

- Importing `effect` or `@zorel/contracts` in a component: add a typed call to `createEngine` instead.
- Putting the engine's secret in JavaScript or loosening the engine's origin rule to let the page call it.
- Adding `src-tauri` to the root Cargo workspace: it is in `exclude` so the GPUI build is unaffected.
