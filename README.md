# Zorel

Zorel is an open source workspace for AI coding agents. You organize work into **projects**, give each project a **team of agents**, and talk to them in **chats** and **multi-agent channels**. Zorel owns the context and the knowledge, so you can switch model, provider or account on any message without losing anything. It runs as a desktop app (Tauri 2 with a React interface; macOS, Windows, Linux) and, when you run a server, in a browser.

## Why Zorel

- **The context belongs to Zorel, not to a CLI session.** Every turn is assembled in layers (base, agent, channel, your memories, project brief and knowledge, agent memories, chat summary, knowledge retrieved for the current message, recent messages) under a budget. That assembly is the resume point for any engine, so switching model or provider needs no handoff.
- **It learns while it works.** Work becomes project knowledge: facts, decisions, how-tos, pitfalls and session notes, versioned with restore. What is about *you* (preferences, ways of working) only enters the context after you approve it.
- **A team of agents, not one chat.** Agents delegate to each other with `@mentions`, every handoff is visible in the chat, and every action that changes something goes through the approval level you chose.
- **Uses what you already pay for.** Subscriptions run through the official CLI you are already logged into (Claude Code, Codex, other ACP agents). API keys from any provider work too. Several accounts per provider, optional automatic failover when a limit runs out, and usage you can see.
- **Light.** One process, one SQLite file, no required external service.

## Features

### Projects, agents and chats
- Projects with a folder on disk, a brief, a default agent, their own agents, chats and knowledge.
- Standalone chats and **channels** with several agents. The lead (★) answers when nobody is mentioned; `@handle` picks who answers; agents pass the turn by mentioning each other (up to 3 replies in a row without a message from you).
- Create and edit agents and teams from the conversation (a proposal card you accept), or in the Builder. Agent versions with restore, export and import without secrets.

### Turn runtime
- Turns run in the background, queued per chat, and survive closing the window. A running turn interrupted by a restart is kept as partial, never replayed.
- Steer a running turn, interrupt it, or **edit from here**: rewind the conversation and, optionally, the file changes made since.
- Runaway guards: a stalled turn, a repeated step loop or a streak of failing steps ends the turn and says why.
- **Pause all** stops running turns and holds the queue and routines until you resume.
- When every route of a chat hits its usage limit, the chat resumes on its own when the limit resets.

### Coding workspace
- Per-turn **diffs** (Changes) and a file browser with tabs, name search and a virtualized tree.
- **Git** panel, integrated **terminal** (PowerShell on Windows, your login shell elsewhere), `package.json` scripts as terminal tabs, running servers with open-in-browser and stop.
- A built-in **browser** agents can drive.
- **Processes**: servers listening inside a chat's folder, live terminals, engine sessions and MCP connections, with live CPU and memory.

### Approvals and tools
- Three access levels per agent: **Workspace** (default), **Ask before** and **Full access**, mapped onto each engine.
- One approval card for native tools and MCP tools: approve once, always allow (revocable rule) or deny with a reason. Pending approvals are persisted and expire. **Needs you** collects everything waiting on you.
- MCP servers, local (command) or remote (URL), global or per project, with a catalog of connectors and OAuth sign-in. Each server has a mode:

| Mode | The agent sees | Asks for approval |
|---|---|---|
| Read only | read tools only | — |
| All, writes with approval | every tool | tools that write or are sensitive |
| All, without asking | every tool | nothing |

Tools are classified by their MCP annotations and, without them, by name (`delete`, `send`, `deploy`… are sensitive). Every turn gets its own session on a **local MCP gateway** with a secret URL: it is the only tool source for any engine, and a call outside the list never runs. Server tokens and headers live in the **system keychain**, never in the database.

### Knowledge
- Knowledge pages scoped to you, a project or an agent: Markdown, full-text search (SQLite FTS5), every edit versioned with restore, pin to keep a page in context.
- Agents search and write knowledge through Zorel tools; a feed shows what Zorel learned.
- Context meter and **Compact** to summarize older messages on demand.

### Models, accounts and usage
- Pick the model on any message. Model ids are `<provider>/<model>`, and models are listed by each engine.
- Multiple accounts per provider, each with isolated credentials (its own CLI login folder for subscriptions, its own keychain entry for API keys).
- Optional **failover**: an ordered list of alternatives per agent or chat, used only when the turn has not acted yet, so no side effect is ever repeated.
- **Usage**: tokens, estimated cost and time per turn, aggregated by agent, project, account and model, plus each subscription's limit windows, reset times and alerts.

### Automation
- **Routines**: scheduled runs of an agent, each in its own chat.
- System notifications when a chat needs you, fails or finishes while you are elsewhere.
- **Move to another computer**: export the whole workspace (database and attachments, no secrets) as one archive and import it elsewhere.

## Engines

| Credential | Engine | How it signs in |
|---|---|---|
| Claude subscription | Claude Agent SDK, running your installed `claude` CLI | `claude auth login` |
| ChatGPT subscription | Codex App Server | `codex login` |
| Other agent CLIs (Gemini CLI, Cursor, Kimi…) | ACP | each CLI's own login |
| API key: Anthropic, OpenAI, OpenRouter, Gemini, or a local server (Ollama, LM Studio) | OpenCode via ACP | key saved in Settings (stored in the system keychain) |

Zorel never reads or stores a CLI's OAuth login. CLIs run without saved sessions, without your user config, hooks or plugins, and only with the gateway's tools. Each provider has its own terms for third-party apps; sharing one subscription among several people through one Zorel is risky.

## Install

Download the desktop app from the [latest GitHub release](https://github.com/gustavowlima/zorel/releases/latest): a `.dmg` for macOS (Apple Silicon), an NSIS `.exe` installer for Windows, and a `.deb` or `.AppImage` for Linux. Releases are **unsigned** (owner decision, 2026-11-30: no Apple Developer ID and no Windows certificate for now), but each file carries the updater's own signature: from 0.8.3 on, the desktop app **downloads a new version by itself** and installs it when you press Restart now. You can also run Zorel from source (below). To run Zorel on a server and use it in a browser, see [docs/server.md](docs/server.md).

Opening an unsigned build:

- **macOS:** the build carries an ad-hoc signature, so it runs on Apple Silicon, but Gatekeeper warns about a downloaded app. Either right-click the app and choose Open (then Open again), or run `xattr -dr com.apple.quarantine /Applications/Zorel.app` once.
- **Windows:** SmartScreen shows "Windows protected your PC". Choose More info, then Run anyway.
- **Linux:** nothing to do.

## Run from source

Requires [Bun](https://bun.sh) 1.4+ and a Rust toolchain (rustup installs the one `rust-toolchain.toml` names on the first `cargo` call). On Linux, Tauri needs the system packages `.github/workflows/desktop.yml` installs (WebKitGTK and friends).

```bash
bun install
bun run dev            # the Tauri desktop app from source: the shell starts the server itself, with your data folder
bun run desktop:build  # `tauri build`: an unsigned installer (not wired for release yet)
bun run desktop:check  # the whole gate: cargo fmt, clippy and test, the type-check and tests of apps/web, the web build
bun run test:app       # Vitest in apps/web (the React UI)
bun run check:app      # type-check web, client and ui
bun run test           # server, mobile, relay, contracts, i18n, client, ui and scripts
bun run typecheck      # the server
bun run lint           # Biome
bun run dev:web        # the browser build in development (it needs an engine in server mode, see docs/server.md)
bun run build:web      # the browser build into apps/web/dist (serve it with ZOREL_WEB_DIR=apps/web/dist)
```

The interface is the desktop app, which starts the server. A server run in server mode with `ZOREL_WEB_DIR` also serves the same interface to browsers (spec 037). Run on its own (`bun apps/server/src/main.ts`) without it, the server answers the API only, for the phone, scripts and tests. Data lives in `~/.zorel` (change it with `ZOREL_HOME`). In desktop mode the server only listens on `127.0.0.1`.

## Structure

```
packages/contracts   API and entities (Effect Schema): the single source of types for the server and the clients
packages/i18n        typed UI message catalog (English is the source)
packages/client      @zorel/client: the engine's typed calls for a UI (Effect lives here only; screens get Promises)
packages/ui          @zorel/ui: design tokens (tokens.css) and React Aria components
apps/server          Bun + Effect HttpApi/RPC + Drizzle over SQLite
  runtime.ts         per-chat turn queue, recovery, guards
  context.ts         layered turn assembly
  engines/           Claude Agent SDK, Codex App Server, ACP
  tools.ts           MCP hub, policy and per-turn gateway
  secrets.ts         keys and variables in the system keychain
  main.ts            routes (the API, and a team server's web pages)
apps/web             @zorel/web: the application, all the React UI (screens, shell, state, components, platform), with DESIGN.md and PRODUCT.md; its build in apps/web/dist is what the desktop window loads and what the server serves to browsers (ZOREL_WEB_DIR=apps/web/dist)
apps/desktop         the Tauri 2 shell, Rust only (src-tauri): window, tray, and the bridge to the server; it starts the server as a child process and loads apps/web/dist
apps/mobile          the Expo phone app
apps/relay           the relay for reaching a phone
apps/site            zorel.dev landing page
crates/zorel-wire    the shell's client for the server (HTTP, RPC, sockets, device sessions, keychain)
```

Architecture, decisions and roadmap: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Releases

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and the server's memory benchmark on every push and pull request; `.github/workflows/desktop.yml` runs the Tauri shell's Rust checks (fmt, clippy, tests) on macOS, Windows and Linux, and the React app's checks, tests and web build once on Linux (`bun run desktop:check` runs all of it locally). A `v*` tag builds the server image, the Linux server bundles and the desktop bundles (ci.yml `desktop-release`) and attaches them to a GitHub release. The desktop release is unsigned (no code-signing certificates for now) and without auto-update. An updater feed (a free minisign key from `tauri signer generate`) is optional and later. The previous Velopack release job was removed.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, checks and conventions, [SECURITY.md](SECURITY.md) to report a vulnerability privately, and [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License

[Apache-2.0](LICENSE). Third-party attributions are in [NOTICE](NOTICE).
