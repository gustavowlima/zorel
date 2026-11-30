# 036 phase 3 — brief for the Rust shell (`apps/desktop/src-tauri`)

> Path note (2026-11-30): `apps/desktop-tauri` is now `apps/desktop`, which holds only the Rust shell (`src-tauri`). The React UI first moved to `packages/app` and was then folded into `apps/web` the same day, so `apps/web` is the application (screens, shell, state, components, platform; `DESIGN.md`, `PRODUCT.md`); `packages/app` no longer exists. `build:web` writes `apps/web/dist` (it was `dist-web`), the Tauri window loads it, and the old `main-web.tsx` is `apps/web/src/main.tsx`. Paths below that say `packages/app` mean `apps/web`; the Tauri platform file is `apps/web/src/platform/tauri.ts` (it was `apps/desktop/src/platform-tauri.ts`). Entries keep their dated wording. The GPUI sources this brief calls the source of truth are in git history only (before the cleanup commit).

The React screens are ported (phase 2). They call Tauri commands that do not exist yet; stubs with the right names and
signatures are registered in `src-tauri/src/main.rs` (`engine_bridge.rs`, `os.rs`, `team.rs`). Your job is to make your commands real.

## Context

- Repo `/Volumes/Gustavo_SSD/dev/zero`. Read `specs/036-react-tauri-migration/spec.md` (D9), `integration-notes.md` (every item marked
  "Rust shell" or "needs from the shell"), `.agent/memory/desktop-tauri.md`, `apps/desktop/AGENTS.md` (the shell's rules; the older GPUI-era rules are in git history),
  and the GPUI app's shell code, which is the source of truth for behaviour: `apps/desktop/src/shell/*.rs`, `apps/desktop/src/engine/mod.rs`,
  `apps/desktop/src/state/connection.rs`, `crates/zorel-wire/src/*.rs` (the HTTP, RPC, socket, link and invite clients you reuse).
- The page reaches these commands through `apps/web/src` (`platform-transport.ts`, `screens/settings/shell.ts`,
  `screens/settings/sections-b/shell.ts`, `screens/terminal/socket.ts`, `screens/chat/composer/upload.ts`). Read the TypeScript caller
  of each command first and match its argument and result shapes exactly; if a shape is wrong, fix the TypeScript caller too and say so.
- The engine accepts only its own secret in the `x-zorel-token` header and an `Origin` matching its host. The secret stays in this
  process (memory only; team-server keys in the OS keychain through zorel-wire). **Never expose a secret to the page.**

## Ownership (Rust is snake_case; the kebab-case rule is for TypeScript)

- R1 bridge: `src/engine.rs`, `src/engine_bridge.rs`, new `src/engine_process.rs` if needed; the `dragDropEnabled: false` window key.
- R2 OS: `src/os.rs`, new `src/shell/` folder (tray, menus, notifications, login item, single instance, URL scheme, updater), the
  `setup` and plugin registration in `main.rs`, `capabilities/default.json`, and the rest of `tauri.conf.json`.
- R3 team: `src/team.rs`, new `src/places.rs` if needed.
- Shared files: `Cargo.toml` (append your dependencies under a comment with your slice's name; justify each one; licences must be
  compatible with Apache-2.0 and pass `cargo deny` rules in `apps/desktop/deny.toml`), `main.rs` (edit only your own handler lines and
  `.manage(...)` calls with unique anchors; re-read the file right before editing). Do not touch other slices' files, the React app
  (except the TypeScript caller of your own commands), `crates/`, or `apps/desktop/` (the GPUI app keeps shipping).

## Rules

- Never commit or change git state. Never launch the app or any window, never reach a real AI provider or a real team server, never
  write to the person's real data folder (tests use temporary folders and `ZOREL_PHONE=off`). Engines in tests are fakes or a local
  throwaway server on a temp home.
- Cross-platform: macOS, Windows and Linux (`cfg` per OS, as the GPUI shell does); pure parts get unit tests; OS calls sit behind
  small functions that tests do not call for real (see `apps/desktop/AGENTS.md`: tests never write the person's files).
- Validate input at the boundary in Rust (paths, URLs, schemes). Explicit errors, never a silent failure. Never expose a stack trace.
- Verify with `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml` and
  `cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- --deny warnings`; run `cargo fmt` on your files
  (edition 2024). Another slice's compile errors may appear while they work: ignore them and re-run.
- Finish what you take. Final report: commands implemented, what is left and why, tests, dependencies added, any decision for the owner.
