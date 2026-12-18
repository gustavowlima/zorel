# 036 phase 2 — brief for porting a screen from GPUI to React

> Path note (2026-11-30): `apps/desktop-tauri` is now `apps/desktop`, which holds only the Rust shell (`src-tauri`). The React UI first moved to `packages/app` and was then folded into `apps/web` the same day, so `apps/web` is the application (screens, shell, state, components, platform; `DESIGN.md`, `PRODUCT.md`); `packages/app` no longer exists. `build:web` writes `apps/web/dist` (it was `dist-web`), the Tauri window loads it, and the old `main-web.tsx` is `apps/web/src/main.tsx`. Paths below that say `packages/app` mean `apps/web`; the Tauri platform file is `apps/web/src/platform/tauri.ts` (it was `apps/desktop/src/platform-tauri.ts`). Entries keep their dated wording. The GPUI sources this brief calls the source of truth are in git history only (before the cleanup commit).

You port one slice of the Zorel desktop UI from the Rust/GPUI client to the Tauri + React app. Several people work in
parallel on other slices of the same working tree: stay inside your slice.

## Context

- Repo: `/Volumes/Gustavo_SSD/dev/zero`. The old UI is `apps/desktop/src` (Rust, GPUI): **it is the source of truth** for
  behaviour, states, copy keys, interactions, keyboard and its tests. The new UI is `apps/web`, inside the Tauri shell `apps/desktop`.
- Read first: `specs/036-react-tauri-migration/spec.md` and `phase0.md`, `.agent/memory/desktop-tauri.md`,
  `apps/web/DESIGN.md` and `PRODUCT.md` (design rules), `apps/desktop/AGENTS.md` (the shell's rules), then
  `apps/web/src/{routes.tsx,app.tsx,engine.ts,state/resource.ts,state/messages.ts}`,
  `packages/client/src/index.ts` and `src/api/*`, `packages/ui/src` (components and `components.css`), `packages/i18n`.
- The engine is `apps/server` (Bun/Effect). Its HTTP routes are `HttpApi` groups in `packages/contracts/src/index.ts`; its
  RPC (`send`, `subscribeChat`, `approvals`, ...) is `ZorelRpc` in `packages/contracts/src/events.ts`. Chat events are
  `ChatEvent` there and in `chat-state.ts`. Look at `apps/server/src/main.ts` only to understand a route's behaviour.
- The page never talks to the engine directly: the Rust shell does (`apps/desktop/src-tauri/src/engine.rs`, reached
  by `src/platform-transport.ts`). You use the typed client: `engine.<domain>.<call>()` from `src/engine.ts`.
- Dev data is disposable: do not write migrations or compatibility paths.

## What you own, and what you must not touch

You own: your screen folders under `apps/web/src/screens/<name>/**`, the `packages/client/src/api/<domain>.ts`
files named in your assignment, and tests next to your code.

- Typed engine calls go in **your** api file: use the contract's schemas (`Schema` from `effect` lives only inside
  `packages/client`; components get plain Promises and plain types). Add a test in `packages/client/src/api/<domain>.test.ts`
  with a fake transport when a call has non-trivial decoding.
- New shared UI: add **new files** in `packages/ui/src/components/`, append your export line to `packages/ui/src/index.ts`
  and your CSS at the end of `components.css` under a comment `/* <your slice> */`. Re-read the file right before editing
  (others append too) and never rewrite it whole. If a component already exists (Button, IconButton, Field, Dialog, Menu,
  Select, Switch, Tabs, Tooltip, Card, Pill, Spinner, AgentFace), use it; extend it only additively.
- New texts: use the shared catalog (`t("key")` from `@zorel/i18n`) when the key exists. For texts that do not exist, put
  them in `screens/<name>/messages.ts` with `defineMessages` (en and pt-BR; copy the Portuguese from
  `apps/desktop/locales/pt-BR.json`, which is generated from the catalog). **Never edit `packages/i18n/src/*.ts`.**
- Do **not** edit: `routes.tsx` (ask in your final report if you need another route), `App.tsx`, other slices' folders or api
  files, anything under `apps/desktop/` (the GPUI app stays as it is), `src-tauri`, root manifests. The shell slice owns
  `App.tsx` and `src/shell/`.
- Add npm dependencies only when needed, with a reason, by editing `apps/web/package.json` and running
  `bun install` at the repo root (shared libraries already chosen: `react-aria-components`, `lucide-react`,
  `@xyflow/react` behind `FlowCanvas`, `react-router`; for markdown use `react-markdown`, for long lists
  `@tanstack/react-virtual`).

## How to build

- Read data with `useResource(load, [lists])`; it reloads when the engine says a list changed. Show loading, empty, failed
  and populated states, as the GPUI screen does.
- Components: React Aria through `@zorel/ui`; colours, sizes and radii only from the tokens (`var(--color-...)`,
  `var(--text-...)`, `var(--radius-...)`); no hard-coded hex or pixel sizes for spacing, type or radii beyond what the
  tokens give. Dark only; no light theme.
- Design rules (from DESIGN.md/PRODUCT.md, summary): one solid primary button per place; controls are pills; cards are
  opaque and get depth from tone, not shadow (floating layers only); no AI glyph icons (a model call uses a speech-bubble
  icon); motion is transform-only and honours `prefers-reduced-motion`; every step has a Back; full keyboard use and visible
  focus; every icon-only control has an accessible name; badges never carry meaning by colour alone.
- Behaviour parity beats polish: port every state, empty/error text, shortcut and drag/drop the GPUI screen has. Port its
  tests as Vitest tests where they check behaviour (state transitions, what is shown, what a click sends), not pixels.
- Pure rules that GPUI keeps in `crates/zorel-model` (ordering, grouping, labels, formatting): port the ones your screen
  needs to TypeScript next to the screen (or in `packages/client` if the engine's data shape is the point), with the Rust
  tests translated. Names in English, comments in English.
- Wiring a global route is not your job: your screen's default export is already registered in `routes.tsx` (a
  placeholder exists at `screens/<name>/index.tsx`; replace it). Inner pages use `<Routes>` under your `/*` path.

## Rules of the repository

- **File and folder names are kebab-case** (owner rule): `color-pick.tsx`, `chart-rules.ts`, `flow-canvas.tsx`, `sections-b/`,
  tests too (`color-pick.test.tsx`). Names inside the files keep their usual case (components PascalCase, functions camelCase).

- Never commit, push or change git state. Never run the app, a dev server or any window; never call a real AI provider or
  send chat messages to a running engine; tests use fake transports and mocks.
- Type-check with `bun check -p apps/web/tsconfig.json` (and `-p packages/client/tsconfig.json`,
  `-p packages/ui/tsconfig.json` when you touch them); never `tsc`. Errors in files that are not yours are other people's
  work in progress: ignore them. Run your tests with `cd apps/web && bunx vitest run <your files>` and
  `cd packages/client && bun test`.
- Secrets never reach the page. Validate input at the boundary; every authenticated action is the engine's to authorize.
- Explicit errors: never swallow an exception silently. Mark a temporary hack `HACK:` with its reason.
- Do the whole of what you take: finish complete sub-features (all states and tests) rather than a thin layer of
  everything. If you cannot finish the slice, say exactly what is left.

## Final report (one message)

What you ported (files), what is left and why, the tests you added and their results, new shared components or
dependencies, the typed calls you added, and anything you need decided or any route you need added.
