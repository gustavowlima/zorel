# apps/desktop

The Tauri 2 desktop shell, Rust only: window, tray, menus, notifications, login item, `zorel://` links and the bridge to
the engine (through `crates/zorel-wire`). It starts the local server (`apps/server`) as a child process and holds its
secret. There is no UI code here: the window loads the application in `apps/web` (`apps/web/dist`; in development the web
dev server on port 1420). `package.json` only carries the Tauri CLI. Rules and decisions: `AGENTS.md`.

## Run and build

```bash
bun run dev            # from the repository root: the app from source
bun run desktop:build  # from the repository root: `tauri build` (builds apps/web first)
bun run desktop:check  # the whole gate (fmt, clippy, cargo test, check:app, test:app, build:web)
```

Needs Bun 1.4+ and the Rust toolchain; on Linux, the system packages listed in `.github/workflows/desktop.yml`.

## Unsigned builds

Releases are unsigned for now (no certificates) and do not auto-update; a new version is a new download. On macOS the
build has an ad-hoc signature: right-click the app and choose Open, or run `xattr -dr com.apple.quarantine <app>`. On
Windows choose More info, then Run anyway in SmartScreen. Linux needs nothing.

## Safety when running

A dev run uses `~/.zorel` (your real data) and your signed-in Claude CLI. Set `ZOREL_HOME` to another folder to keep your
data out of it, but the engine still reaches the CLI's sign-in, so do not send test messages. To use an engine that is
already running, set `ZOREL_ENGINE_URL` and `ZOREL_ENGINE_TOKEN`.
