# Contributing to Zorel

Thanks for wanting to help. Zorel is a local app where AI agents work on your projects: a Bun server (Effect, SQLite),
a native desktop app (Rust, GPUI), and the coding-agent CLIs people already use (Claude Code, Codex,
OpenCode, Gemini CLI). This guide gets you from clone to pull request.

## Setup

You need [Bun](https://bun.sh) 1.4+ and a Rust toolchain (rustup reads `rust-toolchain.toml`) on macOS, Linux or Windows,
and at least one harness signed in (`claude auth login` is the quickest).

```bash
git clone https://github.com/gustavowlima/zorel.git
cd zorel
bun install
bun run dev        # the desktop app from source; it starts the server itself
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
bun run check:i18n   # every string a person reads is in the catalog
bun run desktop:check  # the desktop app: fmt, clippy, typos, cargo deny, and its size ratchet
cargo test -p zorel-native --lib  # the desktop app's unit and UI tests
bun apps/server/bench/memory-recall.bench.ts 1000 --check
```

All of them run on every pull request (the tests that depend on the system also on macOS and Windows). A change
in the server comes with a test. For UI changes, attach a screenshot.

## How the code is laid out

```
apps/
  server/     Bun + Effect: HTTP/RPC API, SQLite (Drizzle), turns, engines (CLIs, ACP, APIs), MCP gateway,
              memory and knowledge, routines, the agents' browser
  desktop/    the desktop app (Rust, GPUI): the only interface; it starts the server as a child process,
              talks to it over HTTP and RPC, and carries the updates and install.sh
  site/       zorel.dev, a static page
crates/       the desktop app's pure core, with no GPUI: wire client, models, signals, markdown, flow canvas
packages/
  contracts/  The API contract (Effect Schema), shared by the server and the desktop app
  i18n/       The string catalog
docs/         ARCHITECTURE.md: decisions, the target architecture and the phases
.agent/       Engineering memory: read .agent/memory/index.md before a task, update it after
```

## Conventions

- **Language.** Code, comments, commits, pull requests, docs and prompts are in English. UI text goes through
  `t()` and the catalog in `packages/i18n`.
- **macOS, Linux and Windows.** Every feature works on the three: use `path.join` for paths, no shell-specific
  commands, and a test for anything that parses system output.
- **Small and direct.** The simple version that works over infrastructure for cases that don't exist yet.
  Comments say why, not what.
- **Dependencies** need a reason in the pull request, and a version published at least two weeks ago.
- **Design system.** Views use the components in `apps/desktop/src/ui` and the theme tokens
  (`apps/desktop/DESIGN.md`); `check:native-ui` refuses sizes written by hand (the scales are in `ui/space`,
  `theme/tokens`, `layout`, `face` and `icon`).
- **Commits** are small and focused, with a message in the imperative ("Add …", "Fix …").

## Pull requests

1. Open an issue first for anything bigger than a fix, so we can agree on the approach.
2. Branch from `main`, keep the change focused, and make sure every check passes.
3. Describe what changed and how you checked it.

## Reporting bugs

Open an issue with your system and its version, the Zorel version (**Settings › General › About**), the engine and
model involved, and the steps to reproduce. A screenshot of the chat with its steps expanded helps a lot.

For security issues, see [SECURITY.md](SECURITY.md) instead of opening a public issue.
