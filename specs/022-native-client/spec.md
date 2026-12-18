# Feature Specification: Native Client as Zorel's Only Interface

> Status (2026-11-30): superseded by `specs/036-react-tauri-migration/`. The GPUI client this spec describes was removed on 2026-11-30; the desktop is now Tauri 2 + React. Kept as history.

**Feature Branch**: `022-native-client`

**Created**: 2026-11-16

**Status**: Cutover done (2026-11-17, plan Phase 6). Parity: parity/web-to-native.md.

**Input**: User description: "Native only: no Electron, no Electrobun, no web app. The GPUI client (apps/native, renamed
apps/desktop at cutover) becomes Zorel's interface, on gpui-kit's gpui-fast, with zgx's practices (signals, pure core
crates, virtualization). Focus: lightness, performance and usability. Where web and native designs differ,
native wins. Delete apps/web and the Electrobun shell at cutover. Light theme stays off for now."

## Context

On 2026-11-16 the owner weighed Electron, Electrobun + React, GPUI, gpui-ce, Slint, Floem, Dioxus, KMP and zgx, and
chose the native GPUI client for lightness. zgx (a retained, signal-driven Rust UI framework) leads on CPU under load in
its own benchmark but is 0.1 and seven weeks old, so its practices are adopted and the framework itself is revisited at
a checkpoint. The engine (`apps/server`, Bun/TypeScript) does not change. Plan: [plan.md](plan.md).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A light app that stays out of the way (Priority: P1)

The person keeps Zorel open all day beside their editor and browser. When nothing is happening, Zorel uses almost no
CPU and little memory; it opens quickly and its window never stutters.

**Why this priority**: lightness is the reason for the native client; without it the switch has no value.

**Independent Test**: leave the app idle and check it schedules no frames or timers without input or a stream; open
it and see the first screen without a blank wait.

**Acceptance Scenarios**:

1. **Given** Zorel open and idle, **When** nothing arrives, **Then** it does no frame work (no animation, polling or
   re-render loop running).
2. **Given** the engine already running, **When** the app starts, **Then** the first screen shows right away.

---

### User Story 2 - Long, live chats stay smooth (Priority: P1)

The person reads and scrolls a long chat while an agent streams a reply. Scrolling stays fluid, the reply appears as it
arrives, and opening a long chat is instant.

**Why this priority**: the chat is where people spend their time and where web views degraded most.

**Independent Test**: a UI integration test on a 500-message chat counts re-renders while a reply streams and mounted
rows while scrolling.

**Acceptance Scenarios**:

1. **Given** a 500-message chat, **When** a reply streams, **Then** only the live reply and its list host redraw; no
   finished row and not the chat screen.
2. **Given** the same chat, **When** the person scrolls, **Then** only the visible rows (plus overscan) are mounted and
   the scroll stays fluid.
3. **Given** the chat list, **When** the person opens the 500-message chat, **Then** it shows without a perceptible
   wait.
4. **Given** a long chat, **When** the person selects text across messages or searches it, **Then** selection and
   find cover every message, not only the ones on screen.

---

### User Story 3 - Everything the person used before is there (Priority: P2)

Every feature the web app offered (routines with "Where it runs" and the Flow view, chat thinking and "use another
model", memory kept at once with Undo, the sidebar foot, new project from a repository, edit-first agent page, …) works
in the native app, in native's design.

**Why this priority**: removing the web app must not remove capabilities.

**Independent Test**: walk the parity list (`parity/web-to-native.md`) row by row; each row has a UI integration test.

**Acceptance Scenarios**:

1. **Given** the parity list, **When** cutover is proposed, **Then** every row is done or explicitly dropped by the
   owner.

---

### User Story 4 - Installs, updates and runs like a native app (Priority: P2)

The person installs Zorel from a signed package or `install.sh`, gets updates in place, finds it in the tray
(Windows/Linux) or the Dock, gets notifications that open the right chat, and can connect to team servers and pair a
phone.

**Independent Test**: install, update and uninstall on macOS, Windows and Linux; pair a device; click a notification.

**Acceptance Scenarios**:

1. **Given** a running turn, **When** an update is ready, **Then** the swap waits for the turn to finish.
2. **Given** a second launch, **When** Zorel is already open, **Then** the existing window comes forward.

---

### Edge Cases

- A chat with very tall messages (huge code block, long diff): row heights are measured and cached; scrolling never
  jumps.
- IME composition (pt-BR accents, Japanese) inside the composer while a reply streams.
- The engine restarts or drops the connection: the window keeps what's on screen and reconnects.
- gpui-fast regresses on a platform: the feature flag returns to gpui-pre without code changes.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Zorel MUST have a single interface: the native client. No browser interface; the engine serves no UI.
- **FR-002**: The client MUST be built on gpui-kit with the `gpui-fast` feature, pinned exactly; the GPUI family is
  bumped together.
- **FR-003**: Domain logic (wire client, store, chat state, routine and crew rules, markdown parsing, flow-canvas core)
  MUST live in crates with no GPUI dependency and be tested without a window.
- **FR-004**: State changes MUST flow through a signals runtime: equal writes are no-ops, batches notify once, list
  length and rows are separate signals with stable ids, and dropping a handle unsubscribes.
- **FR-005**: Views MUST only read view-models and emit intents; no I/O, parsing or sorting in render.
- **FR-006**: Every list that grows MUST be virtualized with measured, cached row heights and stable keys.
- **FR-007**: Streaming MUST append tokens in per-frame batches and re-parse only the open Markdown block.
- **FR-008**: An idle window MUST do no frame work: animations run only while visible and moving, and no polling runs
  in the UI.
- **FR-009**: The client MUST reach parity with the web app's features before cutover; where designs differ, native's
  wins.
- **FR-010**: At cutover, `apps/web`, the Electrobun shell (`apps/desktop`) and the server's web route and login page
  MUST be deleted, and `apps/native` renamed `apps/desktop`.
- **FR-011**: The app stays dark-only for now (no light theme).

### Key Entities

- **Signal / Memo / List**: reactive values the model writes and views subscribe to (see FR-004).
- **View-model**: what one screen reads, derived from the store by memos.
- **Intent**: what a view asks for (send, stop, rename…); the model turns it into engine calls.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Idle: no frame or timer work without input or a stream (checked by a UI test).
- **SC-002**: Streaming redraws only the live reply and the list that hosts it (the list must remeasure the growing row); no finished message row and not the chat screen redraw per token batch (checked by a UI test counting renders).
- **SC-003**: Every growing list mounts only its visible rows plus overscan (checked by a UI test).
- **SC-004**: 100% of parity rows done or dropped by the owner before cutover.
- **SC-005**: Domain crates' tests run without GPUI; the client's test count only grows.

## Assumptions

- The engine API (REST + RPC) and the contracts stay the source of truth; no engine rewrite.
- No benchmark harness (owner, 2026-11-16): performance is held by the architecture rules and the UI tests above.
- The mobile app (spec 021) is separate and keeps using the engine API.
- zgx is revisited when two of: ≥ 0.2 with an API policy, Zeron ships on it, > 2 active maintainers, a clear gain for
  Zorel.
