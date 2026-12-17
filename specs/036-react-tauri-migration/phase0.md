# 036 phase 0 — spike results

status: S3 and S4 done (2026-11-30); S1, S2, S5 pending. GPUI baseline dropped (owner: no GPUI); budgets are absolute: 60 fps (frame <= 16.7 ms).

## S3 — zorel-model port cost

`crates/zorel-model/src`: 6,559 lines, 124 tests, 27 modules. External dependencies that need a TypeScript answer:
`jiff` (dates and time zones), `rust-i18n` (labels), `icu_normalizer` (accent folding in `search.rs`), `dirs` (where
preferences live), `serde_json` with `preserve_order`.

| Group | Modules (lines, tests) | Plan |
|---|---|---|
| View rules to port to TS | tasks (267, 4), agents (472, 8), crew (319, 8), steps (325, 5), trace (221, 5), chat (292, 3), chats (75, 6), people (254, 6), onboarding (251, 6), hue (271, 5), store (334, 3), agent_file (153, 4) | Port with the Rust tests translated to Vitest, one module per change. |
| Dates and formats | format (534, 6), calendar (368, 9), agenda (321, 9) | Port on `Intl` and the Temporal API (or a small date library). The DST and time-zone tests are the risk: keep every one. |
| Labels and search | labels (292, 2), search (226, 8), i18n (61, 1) | Labels read `packages/i18n` directly (the rust-i18n export step goes away). Accent folding uses `String.prototype.normalize("NFD")`. |
| Shell side, not UI | prefs (263, 5), workspaces (402, 7), workspace (249, 4), worktrees (74, 1), processes (164, 2), computer (269, 6), connection (54, 1), remote (9, 0) | Stay in Rust in the Tauri backend, or become Tauri plugins and commands (phase 3). Not ported to the UI. |

Reading of the table:

- About 3,500 lines and 70 tests are pure view rules with no hard dependency. They port one module at a time.
- Dates (1,223 lines, 24 tests) are the part with real risk, because of time-zone and DST behaviour.
- About 1,500 lines belong to the shell and are not a UI port.
- WASM for `zorel-model` is not needed for these groups. It stays an option only if the dates port fails its tests.

Gate input: the port cost is bounded (about 4,800 lines to port, 124 tests to translate). No blocking item found.

## S4 — flow canvas in React

Harness: React 19.3.1 in headless Chromium (software rendering), 3 s of scripted motion, frame cadence with the frame
rate limit off. Edges are one line per node. Median / p95 frame time in ms:

| Mode | Nodes | Pan | Drag one node |
|---|---|---|---|
| DOM + SVG (nodes memoized, drag re-renders the list) | 500 | 0.9 / 2.3 | 0.7 / 1.3 |
| DOM + SVG | 2,000 | 1.3 / 2.4 | 2.1 / 3.2 |
| Canvas 2D (full redraw each frame) | 500 | 0.9 / 1.4 | 0.9 / 1.3 |
| Canvas 2D | 2,000 | 1.7 / 2.5 | 1.8 / 4.3 |

Reading: with the frame limit on, every case holds 16.7 ms (0% slow frames). Uncapped, both approaches stay under 5 ms at
2,000 nodes. The harness has no GPU, so it measures script, style and layout, not real raster cost: the figures are a
lower bound. The decision between DOM/SVG and canvas for `flow-canvas` waits for S1 (a real WebView on macOS) and for
the routines editor's real node count.

## Pending

- S1 shell and GPUI baseline: needs a Tauri 2.13 build and a release build of the GPUI app, run on a throwaway
  engine (`ZOREL_PHONE=off`, temporary `ZOREL_HOME`, no provider account).
- S2 WebView coverage: needs Windows and Linux machines or CI runners.
- S4 flow canvas, S5 chat streaming: React prototypes with measurements.
