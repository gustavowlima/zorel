# Implementation Plan: Native client on GPUI (gpui-fast), built the zgx way

**Branch**: `022-native-client` | **Date**: 2026-11-16 | **Spec**: [spec.md](spec.md) | **Input**: owner decision (2026-11-16): native only, no
Electron, no Electrobun, no web app; GPUI with the practices of zgx (signals, retained ownership, update only what changed).
Supersedes [020](../020-electrobun-desktop/plan.md); builds on [019](../019-native-desktop/plan.md).

## Summary

`apps/native` (GPUI, ~51k lines, 98 tests) becomes Zorel's only interface again. Three changes make it the long-term
base instead of a prototype:

1. **Base**: gpui-kit's `gpui-fast` feature (the same gpui-kit, with longbridge's rendering and layout optimizations
   under it), pinned exactly; a fork with a few patches only when needed, the way Zeron pins its own GPUI.
2. **Architecture**: a pure core in its own crates (wire client, domain model, a small signals runtime, markdown,
   flow-canvas core) with no GPUI in them; views are thin and only read view-models and emit intents. This also caps
   the cost of a later framework change (e.g. zgx) at "rewrite the views".
3. **Discipline from zgx**: fine-grained signals (equality-gated writes, separate list length and row signals, stable
   row ids, batching), virtualize anything that grows and update only what changed. No benchmark harness (owner,
   2026-11-16): UI tests check the structural properties (one entity per token, mounted rows bounded, idle does no
   work).

The engine stays TypeScript (D20). `apps/desktop` (Electrobun) and `apps/web` stay only until the native app covers
daily use; at cutover both are deleted (owner, 2026-11-16) and `apps/native` is renamed `apps/desktop`.

Why not zgx itself (now): 0.1 (7 weeks old), API still changing, two people doing almost all commits; adopting it
means rewriting 51k lines and, if it stalls, owning a ~500k-line UI framework. Why not gpui-ce: it drops gpui-kit
(different crates/API), so the whole component layer would be redone for the same benefit gpui-fast gives in place.
Checkpoint for zgx in "Revisit" below.

## Technical Context

**Language**: Rust (pinned in `rust-toolchain.toml`) for the client and its crates; TypeScript/Bun for the engine.
**UI**: gpui-kit `=0.9.x` with features `gpui-fast` + `component` + `assets` (+ tree-sitter grammars), pinned exactly;
the gpui-pre/gpui-fast family bumped together, never piecemeal.
**Wire**: Effect Schemas in `packages/contracts` → `wire.json` → Rust types at build time (typify), as today.
**Engine link**: the app starts the Bun server (secret on stdin, `ZOREL_PARENT_PID`), REST + RPC over localhost; team
servers over HTTPS with device-signed sessions (019's `net/link.rs`).
**Storage**: none new (window state + places in the app data folder; device keys in the keychain).
**Testing**: unit tests in pure crates (no GPUI, fast); gpui-kit UI integration tests (`#[gpui_kit::test]`) for views,
including render counts and mounted rows; engine suite unchanged. No benchmark harness.
**Targets**: macOS 14+ (arm64, x64), Windows 10/11 x64, Linux x64 (Wayland + X11).

## Architecture

```
 packages/contracts (TS, source of truth) ──► wire.json
                                                  │ build.rs (typify)
 crates/
   zorel-wire      generated types + typed HTTP/RPC/WebSocket client, reconnect, auth      (no GPUI)
   zorel-reactive  Signal / Memo / Effect / List<T> / batch — the signals runtime           (no GPUI)
   zorel-model     Store (agents, projects, chats, routines, memory), ChatState reducer,
                   steps, crew rules, routine rules + graph model, prefs, view-models        (no GPUI)
   zorel-markdown  incremental Markdown → blocks (streaming-safe), code spans for highlighting (no GPUI)
   flow-canvas     core: graph, layout, viewport, hit-test (pure) │ feature "gpui": the view   (split)
 apps/desktop
   bind/           the bridge: a reactive Effect → cx.notify on exactly one Entity
   ui/             Zorel's components on gpui-kit (tokens only; motion built in)
   screens/        thin views: read view-models, emit intents
   shell/          menus, tray, notifications, single instance, login item, updates, places
```

### Rules (enforced in review and, where possible, by `scripts/check-native-ui.ts`)

1. **One direction.** View → intent → model (→ engine) → signal write → only the dependent views re-render. No
   `cx.notify()` from a view about data it doesn't own; no I/O, parsing or sorting in `render`.
2. **Pure core.** `zorel-wire`, `zorel-reactive`, `zorel-model`, `zorel-markdown` and flow-canvas's core never depend
   on gpui. A test of domain behaviour never needs a window.
3. **Signals, zgx-style** (`zorel-reactive`):
   - an equal write does nothing; writes inside `batch` notify once;
   - `List<T>` keeps its length signal apart from each row's value signal, rows have stable ids, so appending a
     message doesn't re-render the others and editing one doesn't re-render the count;
   - a `Memo` recomputes only when a dependency changed; dependencies are collected per run (no stale ones);
   - dropping the handle unsubscribes (owned by the view's Entity, so closing a screen frees everything).
   GPUI still rebuilds a view's element tree when that view is notified, so the unit of update is the **Entity**:
   granular entities (the live reply, each message row, the chat header, each sidebar section) are what make a token
   cost one row, not the transcript.
4. **Grows → virtual.** Transcript, sidebar, memory lists, usage tables, routine runs: GPUI `list` with measured,
   cached heights and stable keys; only visible rows mounted (overscan 2). Selection across rows and "find" handled
   by the model, not by mounted rows.
5. **Streaming.** Tokens append to the live row's signal in batches of one frame (≤16 ms); `zorel-markdown` parses
   incrementally (only the open block re-parsed); finished rows are immutable and never re-parsed.
6. **Stable identity.** Every repeated element's `ElementId` comes from the domain id, never an index.
7. **Tokens only.** Sizes, colours, radii and durations come from `theme::tokens` (generated from `styles.css` until
   the web app is deleted, then the tokens file becomes the source); motion transform/opacity only, honouring reduced
   motion.
8. **Errors explicit.** No `unwrap` on wire data; every failed call shows a state the user can act on.

## Phases

### Phase 0 — gpui-fast (1–2 days)
1. Turn on gpui-kit's `gpui-fast` feature; fix what the compiler flags; `native:check` and the tests green.
2. The app works on macOS and on one Windows and one Linux machine. If gpui-fast breaks something we can't fix, stay
   on gpui-pre pinned and record why.

### Phase 1 — Pure core extraction (≈1 week, no behaviour change)
1. `zorel-wire` from `net/` (http, rpc, link, browser, terminal, types).
2. `zorel-model` from `state/` and the domain halves of screens (`routines/flow/{model,rules}.rs`, crew, steps, prefs,
   labels/format), with their tests moved along.
3. `flow-canvas` split into core + `gpui` feature.
4. Exit: `apps/native` compiles against the crates; every moved test passes without a window.

### Phase 2 — Signals (≈2 weeks, screen by screen)
1. `zorel-reactive` with its own tests (equality, batch, list length vs rows, stale-dependency removal, drop).
2. `bind/` bridge; the Store's collections become `List<T>` signals.
3. Chat first (live reply entity, row entities, header, composer), then sidebar, home, inbox, memory, routines, usage.
4. Exit per screen: a UI test shows the re-render count bounded (one entity per token while streaming).

### Phase 3 — Virtualize and stream (≈1 week)
Transcript and every list on GPUI `list` with measured heights; incremental markdown; frame-batched token appends.
Exit: UI tests show mounted rows bounded and the idle window doing no work.

### Phase 4 — Parity with the web app (≈3–4 weeks, in parallel with 2–3 by screen)
1. Write `specs/022-native-client/parity/web-to-native.md`: the web's "Keep" rows of
   [native-to-web.md](../019-native-desktop/parity/native-to-web.md) plus what the web gained on 2026-11-16 (routines
   draft/"Where it runs"/Flow, chat thinking/other model/Stop per reply, memory keep-at-once, sidebar foot, new project
   from a repository, edit-first single page). The owner's rule: where web and native differ, native's design wins.
2. Port by screen, each with its UI integration test.

### Phase 5 — Shell and distribution (≈1–2 weeks)
Single instance; tray (Windows/Linux); menus; notifications with click → chat; login item; keep awake; places +
device pairing (019's link.rs); signed builds (Developer ID + notarization, Authenticode); updates (019's choice,
Velopack) with the swap waiting for running turns; `install.sh` for macOS/Linux; release job.

### Phase 6 — Cutover (done 2026-11-17; decided by the owner on 2026-11-16, run on 2026-11-17)
Done 2026-11-17: `apps/desktop` (Electrobun) and `apps/web` deleted, with the server's web route, the `/api/login` link and the cookie it set; `apps/native` renamed `apps/desktop` (package, scripts, CI, docs; the crate and the binary stay `zorel-native`, see its AGENTS.md); the `styles.css` tokens replaced by `apps/desktop/src/theme/tokens.rs` as the source (`export-tokens.ts` removed); ARCHITECTURE D11/D20 rewritten; `.agent/memory` updated. Kept on purpose: the team server's one-page answer to browsers (not in FR-010's list, and tested as intended) and the Linux server bundle (its helpers moved to `apps/server/scripts`). Parity: 136 of 214 rows are marked ✓ native in `parity/web-to-native.md`; the other rows were not re-checked at the cutover.

## Revisit zgx (checkpoint, not a phase)

Re-evaluate when any two hold: zgx ≥ 0.2 with a stated API policy; Zeron itself ships on it; more than two active
maintainers; a clear gain for Zorel (CPU under load is where zgx led in its own numbers; memory under load was about
equal). Thanks to Phases 1–2 the cost would be the views and `bind/` only.

## Risks

| Risk | Mitigation |
|---|---|
| gpui-fast diverges from gpui-pre or stalls | Pinned exactly; switching back is the feature flag |
| GPUI API churn on bumps | Bump the family together on a branch; the UI tests decide; fork + few patches if needed |
| Signals fight GPUI's entity model | Signals drive *which* entity notifies, nothing else; no second render tree |
| Virtualized transcript breaks selection/find | Selection and find live in the model over all rows, not in mounted rows |
| Parity takes longer than planned | Electrobun app stays usable until Phase 6; parity tracked row by row |
| Windows/Linux rendering or IME issues | Phase 0 runs on both; CI builds all three; IME test cases (pt-BR, ja) in the UI tests |

## Out of scope

A web app (none; a browser version later could come from gpui-fast's web target or zgx-dom); engine rewrite in Rust;
the mobile app (spec 021).

## Decisions (owner, 2026-11-16)

1. No benchmark harness; performance is kept by the architecture rules and UI tests.
2. Cutover deletes `apps/web` too; only the native app remains, and its folder becomes `apps/desktop`.
3. Light theme stays off for now.

4. SC-002 refined (2026-11-16): the list host redraws with the live reply (MessageScroller remeasures the growing row);
   finished rows and the chat screen must not. Measured before the change: live 1, rows 7, chat 1, list 2 per token.
5. Parity decisions: accent selectable; agent computer + computer apps in scope; Simple/Advanced mode (not "dev
   tools"); pages get a WYSIWYG editor (see parity/web-to-native.md › Owner decisions).
6. Updates (2026-11-17): Velopack (crate and vpk at the same version); the feed is a public Cloudflare R2 bucket (the
   repo is private, so GitHub release URLs can't serve it), published by the release job, `releases.<channel>.json`
   last; a downloaded release installs on quit if nobody restarts for it. Sidebar keyboard: two Tab stops.
