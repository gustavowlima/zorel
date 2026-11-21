# apps/desktop — AGENTS.md

Zorel's only interface (spec 022; started in spec 019): a GPUI window on gpui-kit's unstyled `gpui-base` with the
`gpui-fast` feature, drawing Zorel's own components. It is a pure client of the Bun engine (`apps/server`): the product
logic is the engine's, and this client's domain halves live in `crates/` (zorel-wire, zorel-model, flow-canvas core).
There is no web app and no Electron/Electrobun shell: the cutover (spec 022 Phase 6, 2026-11-17) deleted `apps/web` and
the Electrobun shell, and this folder, formerly `apps/native`, is the desktop app. The engine serves no UI. Spec and plan:
`specs/022-native-client/` (history: `specs/019-native-desktop/`). The Doop prototype (canvas QCZDK_vZug) is the source of truth for the look: where the code or DESIGN.md differ from it, the prototype wins (owner decision, 2026-11-19). Dark only for now.

Naming (decided at the cutover): the folder is `apps/desktop`; the crate and the binary stay `zorel-native`. The binary's
name is part of the shipped app (`CFBundleExecutable`, Velopack's `--mainExe`, `install.sh`'s `pgrep`), so renaming the
package would churn the packaging and the installed executable for no change the person can see.

## Architecture (spec 022, inspired by zgx and Zeron)

```
packages/contracts (TS) ─► wire.json ─► crates/zorel-wire     types + HTTP/RPC/WebSocket client, reconnect, auth   (Phase 1)
                                        crates/zorel-model    store data, ChatState, steps, crew + routine rules,
                                                              routine flow model, prefs, labels, view-model rules (Phase 1)
                                        crates/flow-canvas    pure core │ feature "gpui": the canvas view          (Phase 1)
                                        crates/zorel-reactive Signal / Memo / Effect / List<T> / batch            (Phase 2)
                                        crates/zorel-markdown incremental Markdown → blocks (streaming-safe)      (Phase 3)
apps/desktop  bind/     a reactive Effect → cx.notify on exactly one Entity (Phase 2; chat done)                 (Phase 2)
             ui/       Zorel components on gpui-kit (tokens only, motion built in)
             screens/  thin views: read view-models, emit intents
             shell/    menus, tray, notifications, single instance, login item, updates, places
```

Rules (zorel-wire and zorel-model were extracted from `src/net` and `src/state` in Phase 1; the others come in later
phases):

1. **One direction.** View → intent → model (→ engine) → signal write → only dependent views re-render. No I/O,
   parsing, sorting or allocation-heavy work in `render`.
2. **Pure core.** `zorel-wire`, `zorel-reactive`, `zorel-model`, `zorel-markdown` and flow-canvas's core never depend
   on gpui; their tests never open a window. Domain logic found in a screen moves down.
3. **Signals.** An equal write does nothing; a `batch` notifies once; `List<T>` keeps the length signal apart from
   each row's, rows have stable ids; dependencies are re-collected each run; dropping the handle unsubscribes (the
   owning Entity holds it). GPUI rebuilds a notified view's element tree, so the unit of update is the **Entity**:
   keep them granular (the live reply, each message row, the chat header, each sidebar section).
4. **Grows → virtual.** Transcript, sidebar, memory, usage, routine runs: GPUI `list` with measured, cached heights,
   stable keys, overscan 2. Selection and find run on the model, not on mounted rows. `ui/long_list.rs` (`LongList`) is
   the shared way: rows keyed by domain id, a change splices only the span whose keys changed, the overdraw is two rows of
   `tokens::CONTROL_H`, in pixels. A row whose height can change with its content carries that in its key (`long_list::keyed`), or it keeps a
   stale height. A card drawn row by row (the `settings::list` box) is `long_list::card_row`. Lists on it: the inbox
   (`screens/inbox.rs`), a routine's run history (`routines/sheet.rs` `history_box`, 40% of the window high), memory's facts
   (the groups: one list under the fixed header of tabs, filter, search, Review and Teach), memory's pages (the side list under its header),
   memory's map (a point's panel is one list), agents (the groups, one list under the pinned header), the routines agenda,
   and home's Working now (rows ROW_H high, the box as tall as they are, up to 40% of the window). Each has a 500-row UI test
   whose name ends in `follows_the_scroll`. Not converted: Usage's blocks (bounded: agents, models, accounts, the engine's top 10 replies, ≤ 31 days), the agent page's Work tab (the engine keeps 200 runs, `agentRuns`),
   and the teams section's rows (one row for now, `agents/teams.rs`); the sidebar waits for the owner's design decision. A
   list inside a scrolling column cannot virtualize (its height is unbounded): give it a height first, or make the column
   one list.
5. **Streaming.** Tokens append in per-frame batches (≤ 16 ms); only the open Markdown block is re-parsed; finished
   rows are immutable.
6. **Idle does nothing.** No animation, polling or timer runs without visible motion, input or a stream. UI tests
   check render counts (one entity per token) and mounted rows (visible + overscan). No benchmark harness.
7. **zgx is not a dependency.** Its practices are; the framework is revisited at spec 022's checkpoint. Keeping the
   core pure and views thin is what keeps that switch cheap.

## Signals (spec 022, Phases 2-3)

`crates/zorel-reactive` is the runtime: no GPUI, single-threaded (the UI thread), no dependencies.

- `Signal<T>`: `set` writes nothing when the value is equal (`T: PartialEq`). `replace` always notifies, and `modify`
  notifies only when its closure returns `true`: use them for the wire types, which have no `PartialEq`.
- `Memo<T>` recomputes only when something it read changed, and its readers wake only when its result changes.
- `Effect`, `batch` (writes are visible at once; readers run once when the outermost batch ends).
- `List<T>`: `len()` is its own signal (editing a row does not wake a count), `ids()`/`rows()` track order and
  membership, every `Row<T>` has a stable `RowId`, its own value and `is_removed()`. `sync_by` keeps the ids of the keys
  that stay and writes only the records that changed.
- Dependencies are collected again on each run; dropping a handle unsubscribes it.

Rules for views:

- A view subscribes with `bind::watch(cx, || { sig.get(); })` and keeps the returned `Binding` in a field. It notifies
  its own entity once per frame when a signal it read changed; dropping the entity drops the subscription. Never call
  `cx.notify()` for a signal change, and never expect a signal read in `render` to redraw by itself.
- `Store` mirrors the collections the chat reads as `store.signals.{chats, agents, memories, statuses}` (lists of rows).
  `publish` runs on every notify of the store (`observe_self`), so a change followed by `cx.notify()` reaches them.
  Records are compared as JSON. `StoreData` (the Vec API every screen reads) is unchanged.

Chat (screens/chat*), as built:

- `ChatScreen` owns the event stream and the screen's own state. The shared state lives in `Feed` (screens/chat/feed.rs):
  the `ChatLog` reducer, the rows, the live turns' `LiveSignals { rev, shown }`, each live reply's streams, the open set,
  the parsed-markdown cache, the chat titles for the task chips, the browser pictures and the Builder's mode, in `RefCell`
  fields behind an `Rc`. Rows, the list and the ticker hold the `Rc`; none of them reads or updates the chat entity while
  drawing. A row's control reaches the chat through `Feed::intent` (a weak update of `ChatScreen` when pressed).
- Per-row entities: `LiveReply` (one per live turn, bound to its signals), `MessageRow` (one per finished message, which
  draws again when the chat notifies, not per token), and `Transcript` (the list host: it draws when the MessageScroller's
  state moves, and draws entity rows from the `RowView` registry; other rows come from `Feed::render_row`).
- Streaming (Phase 3, FR-007). A token moves the log at once and marks its turn dirty; the turn draws in the next frame
  (`Feed::schedule_frame`, 16 ms, `FRAME`), so the tokens of one frame are one batch. A frame reveals the text a step
  (`Feed::reveal`), then reads what is on screen into one zorel-markdown `Stream` per text piece of the reply (the text
  between its steps: `live.rs` `LiveStream`, `Feed::sync_live_text`), and the live reply draws the streams' blocks. Only
  the open block of a piece is read again; a finished message is read once (`Feed.parsed`). The elapsed time moves once a
  second while a turn runs (`Feed::tick`). An idle chat schedules no frame: `Feed::behind` is false once the text is shown.
- Task links (`#/chat/<id>`) are chips: a room for the arrow, "Task: name" from the task chat's title (`Feed::chat_titles`,
  cleared when the store notifies), on a wash; a click opens the task in the drawer (ui/markdown.rs `inline`).

Measured (2026-11-17, `screens::chat::draws`, the numbers the tests assert as bounds):

| case | chat | finished rows | live reply | list host |
|---|---|---|---|---|
| one token per frame, 25 frames (SC-002) | 0 | 12 in 2 frames (the 6 visible rows; see below) | 25 (1/frame) | 50 (2/frame) |
| idle minute, window out of focus (SC-001) | 0 | 0 | 0 | 30 (0.5 Hz) |
| 500 messages, opened or scrolled to the middle (SC-003) | | 7 mounted | | |

- SC-002, as measured: the chat draws 0 and no finished row draws in 23 of the 25 frames. Not met: in the two frames where
  the tail-follow offset moves by a line (27 px to 53 px, as the live row wraps), the six visible finished rows draw again.
  They were mounted before, so they are not rows entering the view. The cause is not isolated (the list layer repaints its
  visible rows when the offset and a row's height change together). The test bounds it: a row that draws in a frame that
  did not move the window fails it, and a moving frame may draw six rows at most.
- The list host draws twice a frame in the test: the frame's remeasure and the live row's wake are two notify batches, and
  the test window draws after each. The app draws a dirty window once per display frame, which the test does not model.
- The chat's earlier redraw was the test's own: `frame()` after `run_until_parked` drew the window a second time per frame
  with nothing changed, and the chat (not dirty) was built again (25 renders, all `dirty=false`). The helper now draws
  once. With one draw per frame the chat is 0 with the list host under its view, so the earlier proposal to draw the list
  beside the chat (the shell) is not needed for this count.
- The list host's 0.5 Hz idle redraw is gpui-base's scrollbar: its idle timer is re-armed after each draw. Turning the
  scrollbar off stops it (measured), but the web shows a thin scrollbar and native's design wins, so it stays. A focused
  caret also redraws the chat twice a second (the composer is the chat's child; measured with the window blurred).
- Test harness: a feed's own notify does not always draw the test window (measured: a message after the empty settled
  chat), so the `draws` tests that count mounted rows use `full_frame` (refresh, then draw).

Tests:

- Draw counts: `bind::rendered(view)` counts draws in test builds (`bind::counts::of(view)` reads them). Draw a frame
  with `window.draw(cx).clear(cx)`: `render_frame` refreshes the whole window first, so it counts every view.
- `bind::rendered_row(view, key)` counts draws per row (a finished message draws with its id): `counts::rows` and
  `counts::forget_rows` read and reset them.
- `chat::draws` (`screens/chat.rs`): `a_frame_of_tokens_draws_only_its_live_reply_and_the_list` (SC-002: the bounds above,
  a row drawn only in a frame that moved the window, an empty delta draws nothing), `an_idle_chat_schedules_no_frame_or_timer_work`
  (SC-001), `a_500_message_chat_mounts_only_its_visible_rows` (SC-003). They run in the normal suite.
- Parity UI tests: `chat/feed.rs` `the_summary_opens_to_its_text_and_marks_the_messages_it_covers` (3.5);
  `chat/reply.rs` `a_click_on_a_task_chip_opens_the_task` (3.9: a press on the chip's label opens the task),
  `a_task_link_is_drawn_as_a_chip_in_its_reply`, `a_reply_code_block_names_its_language_and_copies_its_text` (9.1, replies);
  `screens/routines/flow/fields.rs` `a_step_test_output_is_a_code_block_that_copies` (9.1: the flow card's and the
  delivery's test output); `screens/approval.rs` `a_command_approval_shows_its_command_as_a_code_block_that_copies` (9.1:
  approvals, and the inbox through them). Unit: `chat/live.rs` `a_growing_text_reads_like_the_whole_text`,
  `ui/markdown.rs` `a_task_chip_is_named_after_its_task_or_says_open_the_task`, `an_image_shows_its_alt_text_not_its_source`,
  `a_code_span_inside_a_link_keeps_its_marks_and_strike_is_a_mark`; `ui/text_select.rs`
  `a_press_is_taken_once_by_the_text_it_began_in` (a press survives the repaint before its release: `selectable.rs` keeps
  it in the selection, not in the text's element). `crates/zorel-markdown/tests/roundtrip.rs` `an_image_reads_its_alt_text_and_writes_its_source`.
- Not tested per surface: `screens/routines/flow/trace.rs` (a run's output, 9.1): drawing a run needs its wire detail, and
  the block is `code_block` as in every other surface.
- `chat::controls` presses the row controls (copy, Continue, Stop) by their `test_slot` ids and checks the chat still
  draws; a re-entrant borrow of the feed's state panics there. Ids a test presses must be `test_support` elements: wrap
  a control with `chat::test_slot`. `bind` tests: a write notifies the entity that read it, an equal write nothing, and
  dropping the entity releases the subscription.
- `cargo test -p zorel-reactive` runs the runtime (no window). `cargo test -p zorel-markdown` runs the streamed reader
  (closed blocks are not read again: `stream.rs` tests count the bytes read) and the page editor's rules.
- `tests/rpc_live.rs` runs against a real engine and sends a chat message to a provider: run it knowingly, not in the
  normal suite (`cargo test -p zorel-native --lib` is the unit and UI suite).

## Workspaces (spec 023, stage 1: local)

- Registry: `crates/zorel-model/src/workspaces.rs` (pure, tested) — `workspaces.json` in the config folder (`config_dir`, test-isolated via
  `guard_writes`/`redirect_config_dir`): `{id, name, color, home, createdAt}` (`color`: a named hue's key or `#rrggbb`, as an agent's; held in memory as the
  tone `face::hue` draws; a list saved with the old index reads it as that hue and saves the key) in order; the order is ⌘1…9. The app holds it
  as the `shell/workspaces.rs` global (`Workspaces::get`/`update`, which saves). New folders: `<data_dir>/workspaces/<id>/` (`prefs::data_dir`,
  the redirected folder in tests); `create` refuses a folder nested in another workspace's.
- First run: no list → today's folder (`legacy_home`: ZOREL_HOME, else ~/.zero only if ~/.zorel is absent, else ~/.zorel — the server's own
  `defaultDataDir`) becomes the first workspace, id `"local"` (`FIRST`: the place id this computer always had), named Personal/Pessoal. Nothing
  in that folder is read or written; an unreadable list is used as that one workspace but never saved over.
- A workspace is a place: place id = workspace id (`is_local` = not an origin), places = workspaces then team servers
  (`shell::workspaces::places`). Each runs its own engine (`launch(home)` → `Target::Start` with ZOREL_HOME, own port and secret); `run()`
  starts every one (not with `--engine`, which attaches the first only); quit stops all (`place_connections`). `warm_workspaces` makes every
  running workspace's `Root` when the window opens, so notices and statuses are followed in the ones not shown; a notification's title is
  "<place> · <title>" when there is more than one place. `Turns::sync_place` keeps each local store's running turns apart.
- `EngineConnection.place` names its place; `epoch` makes an old socket loop or a late start drop out after `halt`/`reconnect`.
  `app::start_workspace` / `stop_workspace` (never the open one; drops its Root, whose store holds the old address) / `remove_workspace`
  (switches away, stops it, unregisters, deletes the folder 2 s later only when `owns_folder`: never ~/.zorel).
- UI: the sidebar foot switcher (`screens/sidebar.rs` `place_picker`, `ui/menu.rs` `Menu::swatch`/`secondary`): workspaces (swatch, name,
  "On this computer", ⌘N, ✓), Team servers, New workspace…, Connect to a server…. Right-click a workspace row → its edit sheet
  (`screens/workspaces.rs` `edit_dialog`: name, colour, Remove…; `confirm_remove` offers Export first via `export_to_file`, shared with
  Settings › Storage). A menu inside the dropdown would close on its own outside-press, so the right-click opens a sheet, not a submenu.
  New workspace (`create_dialog`): name, colour, Start = From scratch | Copy from another (source chips + checklist, Routines off, Projects
  and chats locked); Create → registry entry, `start_workspace`, wait Ready (150 s), then `GET /api/workspace/bundle?items=…` on the source
  and `POST /api/workspace/bundle` on the new one (generated `WorkspaceBundle`/`WorkspaceBundleSummary`), receipt via the kit's
  `push_notification`, switch. Settings › Processes ends with a Workspaces group (state, each engine's memory from its `/api/processes`,
  Stop/Start) when there are two or more.

## Read first

1. Load the **`gpui-kit`** skill and read its Coding Guides (`.claude/skills/gpui-kit/references/coding-guides.md`):
   "Architecture at a glance" and "Rules for coding agents" always, then the section for the change.
2. For anything visible, load **`gpui-kit-design-guides`** for desktop conventions (keyboard, overlays, states,
   copy), and `DESIGN.md` + `PRODUCT.md` in this folder (moved from the web app at the cutover) for Zorel's identity.
   **The Doop prototype wins** on colour, faces,
   scenes and tone (it overrides these files where they differ); the kit's guides win on desktop conventions.
3. Search the pinned source for signatures (`~/.cargo/registry/src/*/gpui-pre-0.3.12`, `gpui-base-0.9.1`) instead of
   translating React, CSS or old GPUI examples by analogy.

For each change, name: behaviour owner and presentation owner; retained identity and state lifecycle; pointer,
keyboard, focus and accessibility contract; layout and overflow owner; theme tokens used; the test that fails if it
regresses.

## Commands

```bash
bun run dev               # cargo run -p zorel-native: the app, which starts the engine
bun run native:hot        # hot-patch function bodies (~2.6s) with dx serve; `r` rebuilds
bun run native:dev -- --engine http://127.0.0.1:4319 --token <t>   # rebuild + relaunch on save (watchexec)
bun run desktop:check     # fmt, clippy -D warnings, typos, cargo machete, cargo deny, UI and i18n ratchets
bun run desktop:build     # release binary; `bun run desktop:package -- --version X.Y.Z` makes this system's installers
cargo test -p zorel-native
cargo test -p zorel-wire -p zorel-model -p flow-canvas   # the pure core: no window
cargo test -p flow-canvas --no-default-features          # the flow core alone: no gpui in its graph
MTL_HUD_ENABLED=1 bun run dev   # FPS on macOS
samply record cargo run -p zorel-native --release
```

## Architecture constraints

- **Engine boundary.** Every wire type is generated from `packages/contracts/schema/wire.json` by
  `crates/zorel-wire/build.rs` (never hand-written).
  Missing a type? Add it to `packages/contracts` first, regenerate, then use it here.
- **Layers.** The pure core: `crates/zorel-wire` (the contract's types; HTTP, RPC, sockets, device sessions) and
  `crates/zorel-model` (the store's data, chat state, crew and routine rules, preferences, labels, view-model rules),
  with no GPUI and tests that run without a window. The app's `src/net`, `src/state`, `src/format`, `src/labels`,
  `src/i18n` and `src/runtime` re-export those crates under the same paths; what stays in `src/state` are the entities
  that hold the data and do the I/O (`Store` derefs to `StoreData`, `EngineConnection`, `Prefs` as a GPUI global).
  `src/ui` (Zorel components on `gpui_kit::base`) → `src/screens`. `src/shell` holds OS integration (tray, menus,
  notifications, updates). Lower layers never import higher ones; the crates never import the app.
- **Interface text.** `zorel-model` carries its own `rust_i18n` backend over `apps/desktop/locales` (rust-i18n resolves
  `t!` in the crate that calls it). `bun run check:i18n` checks the keys in the app and in the model.
- **Units.** `RenderOnce` for stateless components; `Entity<T>` when state outlives a frame (lists, composer, panels).
  Custom `Element` only for measured drawing (frames, terminal grid).
- **Own components on gpui-base.** The look is Zorel's: build on `gpui_kit::base` behaviour (Button, Popover and
  positioner, Input/Textarea, focus, a11y, spring/transition) and draw with our `src/ui` components. gpui-component
  stays only where it solves something heavy and invisible (MessageScroller, the input editor, the dialog host,
  tooltips) until we own it; never for buttons, selects, menus, tabs or surfaces (its one radius, stroke-2 icons and
  20/24/32 heights miss the prototype). Docs: https://gpui-kit.com/llms.txt.
- **Scales.** Sizes and radii from `theme/tokens.rs`, spacing from `ui/space` (the web's 4px grid), icons through
  `ui/icon` (16/15/13, stroke 1.6), durations from the `ui/motion` catalog. No literal px for spacing.
- **Hot reload.** `bun run native:hot` (Subsecond). Every `impl Render` delegates to `fn view(..) -> impl IntoElement +
  use<>` through `crate::hot::call`, or it won't hot-patch.
- **Reuse.** Screens compose `src/ui/` components (Button, NavRow, AgentFace, card, code_block, markdown…); look there
  first, extend a component for a variant, and extract a shared one the second time a style or behaviour repeats.
  Motion lives in the component (`ui/motion`), so every use moves the same way.
- **Identity.** Repeated elements get stable domain ids (`ElementId` from chat/message/agent ids), never indexes.
- **Behaviour vs presentation.** Focus, selection, overlays, virtualisation, springs come from `gpui-base`;
  colours, sizes and motion values come from the theme (`src/theme/tokens.rs`). No raw
  hex or pixel literals outside the theme.
- **Async.** Network on the tokio runtime (`crates/zorel-wire/src/runtime.rs`, re-exported as `runtime`); results reach
  views through entity updates; never block the UI thread (markdown parsing and image decoding run off-thread).

## Theme and motion

`src/theme/tokens.rs` is the source of the palette, sizes and durations; `themes/zorel.json` is gpui-component's theme and is
kept in step with it by hand. Both were exported from the web app's `styles.css` until the cutover; nothing generates them
now (the `bun run tokens` script went with the web app), so a colour change edits `tokens.rs`, and `zorel.json` where the
kit's components need it. The UI tests and the app in both places check it.
Motion uses `gpui_base::spring` / transitions with Zorel's motion tokens and always honours reduced motion.
Colours (owner, 2026-11-17): an agent's or a workspace's colour is a `zorel_model::hue::Hue` (twelve named hues, tokens
`agent_1…12`, or the person's own `#rrggbb`, fitted by `hue::fit` so the eyes keep contrast). Screens hand it around as a
`usize` tone: a plain position is the derived hue (`position % 6`), a chosen one is encoded above it (`Hue::tone`), and
`face::hue` is the one decoder. An agent's tone comes only from `Store::tone` (`hue::agent_hue`: `Agent.color`, else its
place), so faces, chips, mentions, tints and chart series stay in step. Every colour choice is `ui/color_pick.rs`
(`ColorPick`: wrapping swatches, the chosen ringed, one Tab stop with ←/→ and Enter/Space, names from `colorPick.hues.*`,
"+" opens the custom popover). Users: the workspace sheets and the agent page's Profile. Not on it: Settings › Appearance's
action colour (other rule: white text must read on it, `prefs::check_accent`).
Charts (`ui/chart.rs` `lines`, the one chart): monotone curves that never pass their points (or straight segments, for a
limit's history); the readout's guide, dots and tooltip glide between columns on a spring (`motion::GLIDE_MS`) and fade in
and out (`HOVER_MS`); hidden, they snap to the column; at rest they ask for no frame. The axis names at most six columns and
only where their measured labels fit (`ticks`: the first, a marked one and the last always; no two ever overlap).
Bars: every progress or proportion bar is `ui/meter.rs` (`Meter`: 6 px, rounded, on `bg_control`; `limit` is the accent,
the warning from 60% or when the pace crosses the limit, the danger from 80%; the pace is the same colour, light and
solid, behind the used part, never stripes; `share` is the accent; `stacked` lays parts side by side). Never draw a bar by
hand on a screen.
Selects: every choice from a list is `ui/select.rs` (`Select`), never the kit's. Past 8 options it is a combobox (the
trigger is the text field; the search folds case and accents and reads each option's `keys`, zorel-model `search.rs`);
every select takes ↑/↓, Enter, Esc and Tab. Its list is the trigger's width (wider, up to `layout::LIST_W`, only for a
narrow trigger), left-aligned, flipping above when there is no room; an empty select shows a muted "Choose…".
Reordering: every user-ordered list drags live with `ui/reorder.rs` (the sidebar's `Flip` + `Ghost`; a short list in a
form uses `Sortable`: a grip shown on hover or focus, Alt+↑/↓ on a focused row, the new order handed to its owner).
Never up/down buttons or menu items (owner, 2026-11-17). Users: the sidebar, backup models (`screens/failover.rs`, on the
agent page and in Settings › General) and a team's member order (`agents/teams.rs`).
Ambient backdrops follow rule 6 too: `ui/orbit.rs` (`Orbit`, behind Home and the splash/first run) is its own entity
and draws only itself, at most every `motion::AMBIENT_FRAME_MS` (~30 fps; every display frame only during the opening and
a dim or a `stage` change), and only while its window is active and visible and motion is not reduced. Otherwise it
schedules no timer and no frame and draws one still frame; its clock stops with it, so it resumes where it stopped. Its
static lines (rings, dials, spokes) are built once per size, stage and zoom, and moved for the pointer's lean. Tests:
`ui::orbit::frames` and `home::draws`.
Type roles (DESIGN.md › Type roles, 2026-11-17): Display = first-run/Home headline and hero totals; Title = page, dialog
and drawer title; Lead = Home's lead sections and a card's title; Body 600 = the window strip's title and a drawer
section's title; Small 500 muted = a group's title (`layout::heading`, the only one); Small dim = a group's or a field's
hint (`field::hint`); Small 500 secondary = a field's label (`field::label`); Body 500 = a row's title; Small muted = a
row's description and metadata; Body = reading text, dialog descriptions, empty states, buttons, menu rows; Label = pills,
counts, badges and menu/list group headings. Weights 400/500/600 only. Numbers that tick take `tabular_nums()`. No
`.text_size(...)` outside `ui/type_scale.rs` (check:native-ui; a zooming canvas uses `type_size_zoomed`).
First run (`screens/onboarding.rs`, owner-approved prototype): one question per step, Enter goes on everywhere, Back on
every step after the first. Its rules are pure in zorel-model `onboarding.rs` (keyword → agent template, trust level →
what the agent does without asking, true to `apps/server/src/engines/policy.ts`; change both together). A shared element
that moves between steps is one overlay eased toward slots measured as laid out (the agent's face), never two elements
swapped; at rest it asks for no frame.

## i18n

Text comes from `packages/i18n` only, exported to `locales/<lang>.json` (rust-i18n format) by `scripts/export-i18n.ts`.
Never edit `locales/<lang>.json`. Accessible names come from the catalog too (unlike gpui-kit's own crates). Plurals go
through the helper in `crates/zorel-model/src/i18n.rs`. `bun run check:i18n` fails on a `t!` key missing from the catalog.

## Dependencies

- `gpui-kit` pinned exactly with `default-features = false` plus the `gpui-fast` feature. **Bump the whole `gpui-pre-*` / `gpui-fast-*` family together** with
  exact pins, refresh `Cargo.lock`, run the tests, then refresh the vendored skills in `.claude/skills/gpui-kit*` (see
  their `SOURCE.md`). gpui-ce is not used (it drops gpui-kit).
- Dates and time zones: `jiff` `=1.0.0` in zorel-model and the app, with the same features (the manifests say why). It
  replaced chrono and chrono-tz, which are abandoned (RUSTSEC-2026-0543 and -0555, no patched versions; owner decision
  2026-11-17). The time zone database is the system's zoneinfo on macOS and Linux (`TZDIR` is respected) and jiff's
  bundled copy on Windows (`tzdb-bundle-platform`: Windows has no system copy; it carries tzdata 2026f). The computer's
  zone is `TimeZone::system()`. Zone rules follow the OS's tzdata, so zones whose rules changed after chrono-tz froze
  (Casablanca, parts of Canada, Cuba, Chisinau) follow the current rules. A Linux with no zoneinfo offers only the
  person's own zone (`tzdb-bundle-always` would embed one everywhere; it is not enabled).
- chrono stays in Cargo.lock only through the GPUI kit (gpui-base, gpui-component, the gpui-pre and gpui-fast family).
  `deny.toml` ignores RUSTSEC-2026-0543 for it; drop that ignore when the kit migrates.
- The crates use the app's exact pins for shared dependencies, so Cargo builds one copy of each. `serde_json` in
  zorel-wire and zorel-model enables `preserve_order` on purpose: objects keep the engine's key order (the flow's fields
  are listed in it), as the app has always built them.
- `gpui-fast` is on (spec 022 Phase 0, 2026-11-16). gpui-kit 0.9.1 still compiles `gpui-pre` alongside it (a
  non-optional dependency of its manifest); `gpui_kit::*` re-exports gpui-fast. Any crate that names GPUI directly must
  build on gpui-fast too, or the types won't match: `gpui-tray` is vendored in `vendor/gpui-tray` with its "gpui-kit"
  backend pointed at `gpui-fast =0.1.15` (`[patch.crates-io]` in the root `Cargo.toml`). Bump that pin with the family;
  drop the vendor copy once upstream gains a gpui-fast backend.
- Every new crate needs a reason in the commit and must pass `cargo deny` (Apache-2.0-compatible licences, crates.io
  or the pinned Zed git rev only). Never Zed's GPL crates (ui, theme, editor, terminal, markdown, auto_update) — use
  them as reference only.
- Shell (spec 022 Phase 5, row 1.11/1.12). `velopack` `=1.3.39-g8d2844f` (MIT) is the update: `shell/updates.rs`. It is
  a git build on the index (the `-g` suffix), chosen because the plain 1.2.161 needs zip 8, which has open advisories
  (cargo deny: RUSTSEC-2026-0367..0369, 0429, fixed from zip 9). Its own HTTP client (ureq) is the one new stack. The feed
  is `ZOREL_UPDATE_URL`, read at build time (`option_env!`): the packaging job sets it; unset, nothing is checked. Outside
  a Velopack install (`cargo run`) the manager reports NotInstalled and the update stays Idle.
- `libc` (unix only) for `killpg`: the engine runs in its own process group and quit sends it SIGTERM
  (`engine/mod.rs` `Engine::stop`), so the agents the server started stop with it. `winreg` (windows only) writes the Run
  key for opening at login (`shell/login_item.rs`); the builders for the LaunchAgent, the autostart entry and the Run
  value are pure and tested, and tests never call `enabled`/`set` for real.
- `auto-launch` is gone (spec 022 Phase 5): the login item is written by `shell/login_item.rs` on each system.
- One Zorel at a time: the `single-instance` lock (`shell/single_instance.rs`); a second launch wakes the first over a
  local socket (`$XDG_RUNTIME_DIR` or the temp folder on Unix, the named pipe `\\.\pipe\dev.zorel.desktop` on Windows),
  and the first one shows its window.

## Security

The per-launch secret is created here, given to the engine on stdin, kept only in memory and sent as `x-zorel-token`
to the local engine only; team servers use their own credential from the keychain. Links open only if http(s);
markdown never renders raw HTML. See `specs/019-native-desktop/research.md` R4.

## Platforms

macOS (arm64; Intel is not released, see ci.yml's desktop-release), Windows x64, Linux x64 (Wayland + X11). CI: `.github/workflows/desktop.yml` on all three. State
plainly what could not be exercised live.

## Testing

Test behaviour, state transitions and data flow, not pixel sizes. One builder test per Zorel component. Domain tests
live in the crates and run without a window (`cargo test -p zorel-wire -p zorel-model`). UI integration tests
(`#[gpui_kit::test]`, `TestAppContext`) assert state, focus, layout and accessibility. Contract tests in `tests/` run
against a real engine in a temp `ZOREL_HOME`; one of them sends a chat message, and a temp home can still reach a
provider account the machine is signed in to, so run that one knowingly.

Tests never write the person's files. Every save in a test build calls `state/prefs.rs` `guard_writes()` first, which points the app's folder at a temp one (`screens/settings/harness.rs` `isolate_config`, through zorel-model's `redirect_config_dir`). A new save path of the app's files calls `guard_writes()` too.
