# Contributing to Zorel

Thanks for wanting to help. Zorel is a local app where AI agents work on your projects: a Bun server (Effect, SQLite),
a desktop app (a Tauri 2 shell around a React interface, also served to browsers in server mode), and the coding-agent CLIs people already use (Claude Code, Codex,
OpenCode, Gemini CLI). This guide gets you from clone to pull request.

## Setup

You need [Bun](https://bun.sh) 1.4+ and a Rust toolchain (rustup reads `rust-toolchain.toml`) on macOS, Linux or Windows,
and at least one harness signed in (`claude auth login` is the quickest).

```bash
git clone https://github.com/gustavowlima/zorel.git
cd zorel
bun install
bun run dev        # the Tauri desktop app from source; the shell starts the server itself
```

Handy environment variables:

| Variable | What it does |
|---|---|
| `ZOREL_HOME=<dir>` | Use another data folder (default `~/.zorel`): a fresh install, a copy to test against |
| `PORT=<n>` | The server's port (default 4317) |
| `ZOREL_MEMORY_MODEL=<provider/model>` | The model that consolidates memories (default: the chat's) |
| `ZOREL_API_ENGINE=direct` | API-key models run on the direct engine instead of OpenCode |

## Checks

```bash
bun run typecheck
bun run lint
bun run test
bun run test:app     # Vitest in apps/web (the React UI)
bun run check:app    # type-check web, client and ui (bun check -p, never tsc)
bun run desktop:check  # the whole desktop gate: cargo fmt, clippy and test, check:app, test:app, build:web
bun apps/server/bench/memory-recall.bench.ts 1000 --check
```

All of them run on every pull request (the tests that depend on the system also on macOS and Windows). A change
in the server comes with a test. For UI changes, attach a screenshot.

## How the code is laid out

```
apps/
  server/     Bun + Effect: HTTP/RPC API, SQLite (Drizzle), turns, engines (CLIs, ACP, APIs), MCP gateway,
              memory and knowledge, routines, the agents' browser
  web/        the application: all the React UI (screens, shell, state, components, platform), with DESIGN.md and
              PRODUCT.md. Its build (bun run build:web, apps/web/dist) is loaded by the desktop window and served to
              browsers by the server (ZOREL_WEB_DIR=apps/web/dist)
  desktop/    the Tauri 2 shell, Rust only (src-tauri): window, tray; it starts the server as a child process and
              holds its secret (the page asks it over IPC). No UI code. Read apps/desktop/AGENTS.md
  mobile/     the Expo phone app; relay/ the relay for reaching it
  site/       zorel.dev, a static page
crates/
  zorel-wire/ the shell's client for the server (HTTP, RPC, sockets, device sessions, keychain)
packages/
  contracts/  The API contract (Effect Schema), shared by the server and the clients
  client/     @zorel/client: the engine's typed calls for a UI (Effect lives only here)
  ui/         @zorel/ui: design tokens (tokens.css) and React Aria components
  i18n/       The string catalog
docs/         ARCHITECTURE.md: decisions, the target architecture and the phases
.agent/       Engineering memory: read .agent/memory/index.md before a task, update it after
```

## Conventions

- **Language.** Code, comments, commits, pull requests, docs and prompts are in English. UI text goes through
  `t()` and the catalog in `packages/i18n`, or a screen's own `messages.ts`.
- **macOS, Linux and Windows.** Every feature works on the three: use `path.join` for paths, no shell-specific
  commands, and a test for anything that parses system output.
- **Small and direct.** The simple version that works over infrastructure for cases that don't exist yet.
  Comments say why, not what.
- **Dependencies** need a reason in the pull request, and a version published at least two weeks ago.
- **Design system.** Screens use the components in `@zorel/ui` and the tokens in `packages/ui/src/tokens.css`
  (rules in `apps/web/DESIGN.md`); no literal colors or sizes in screens. No script enforces this yet, so
  reviewers check it. Screens never import `@zorel/contracts` or `@tauri-apps` (only `apps/web/src/platform/tauri.ts` may import `@tauri-apps`), and `effect` is used only in
  `packages/client` (tests enforce the imports).
- **Installing a build.** Desktop releases are unsigned and do not auto-update for now (no certificates, no update
  feed). On macOS right-click the app and choose Open, or run `xattr -dr com.apple.quarantine <app>`; on Windows
  choose More info, then Run anyway in SmartScreen; Linux needs nothing. A new version is a new download.
- **Commits** are small and focused, with a message in the imperative ("Add …", "Fix …").

## Pull requests

1. Open an issue first for anything bigger than a fix, so we can agree on the approach.
2. Branch from `main`, keep the change focused, and make sure every check passes.
3. Describe what changed and how you checked it.

## Reporting bugs

Open an issue with your system and its version, the Zorel version (**Settings › General › About**), the engine and
model involved, and the steps to reproduce. A screenshot of the chat with its steps expanded helps a lot.

For security issues, see [SECURITY.md](SECURITY.md) instead of opening a public issue.
