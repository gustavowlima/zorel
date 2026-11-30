# 036 phase 2 — cross-slice integration notes

> Path note (2026-11-30): `apps/desktop-tauri` is now `apps/desktop`, which holds only the Rust shell (`src-tauri`). The React UI first moved to `packages/app` and was then folded into `apps/web` the same day, so `apps/web` is the application (screens, shell, state, components, platform; `DESIGN.md`, `PRODUCT.md`); `packages/app` no longer exists. `build:web` writes `apps/web/dist` (it was `dist-web`), the Tauri window loads it, and the old `main-web.tsx` is `apps/web/src/main.tsx`. Paths below that say `packages/app` mean `apps/web`; the Tauri platform file is `apps/web/src/platform/tauri.ts` (it was `apps/desktop/src/platform-tauri.ts`). Entries keep their dated wording.

Collected from the slices' final reports; resolved when all slices are in (owner of each item in brackets).

## Agents slice (done 2026-11-30)

Ported: list, teams, new-agent menu, import/export, agent page with tabs, backup models, builder. Tests: 23 (screen),
46 (`packages/client`), 15 (`packages/ui`). Nothing was run in a window or against an engine.

Route targets it guessed (confirm against the slices that own them):
- `/settings` for Providers, Connectors, Skills and the default backup list [settings A/B: sub-routes].
- `/memory?owner=<scope>` [memory], `/routines?agent=<id>` [routines], `/usage?agent=<id>` [usage],
  `/chat/:id?at=<messageId>` [chat core].

To decide or hand over:
- "Chat with" creates a chat with `POST /api/chats` when the agent has none; GPUI opens Home with the agent picked.
- Chat core must handle Builder mode for the chat `/agents/builder` opens, and "a single new agent opens its page".
- Left out: own-computer lent-folders and computer-apps editors (settings slice), routines history sheet in Activity
  (routines slice), virtualization of long lists (`@tanstack/react-virtual` is not installed), export goes through an
  anchor download (HACK in `transfer.tsx`: the shell should use a save dialog).
- `agents/testing.rs` is a test harness, not a UI: nothing to port.

## Composer + model picker slice (done 2026-11-30)

Ported: `Composer`, `MessageBox`, `QueueTray`, `PendingTray`, model picker and `AccessPicker`. 96 tests under `screens/chat`
(11 files), 5 in `packages/client`. Nothing run in a window.

Needs from the Rust shell (phase 3, `src-tauri`):
- **`engine_upload` command (file uploads do not work until it exists).** The page calls
  `invoke("engine_upload", bytes, { headers })` with headers `x-chat-id`, `x-file-name` (URI-encoded), `x-file-type`; the
  Rust side wraps `zorel_wire::Http::upload` (`POST /api/chats/{id}/attachments`) and returns the attachment JSON. Until
  then a send with files fails with `composer.uploadFailed` and the text returns to the box.
- **`dragDropEnabled: false`** on the window in `tauri.conf.json`, or Tauri swallows HTML5 file-drop events.

Needs from other slices:
- Chat core: route `onCommand("set-up", provider)` to Settings › Providers (GPUI `provider_page` mapping not ported);
  render `<Composer ... />` with the props listed in the slice report; Home uses `MessageBox` directly.
- Shared libraries only resolve from `packages/ui` (`react-aria-components`), so screens import them through `@zorel/ui`.

Differences from GPUI: handle chips are drawn behind a transparent textarea; the queue persists as texts only in
`localStorage`; provider marks are initials (logo assets not in the app yet); limit windows show the percentage only;
the `+` menu shows labels only (the shared `Menu` has no hint line).

## Memory + knowledge + pages slice (done 2026-11-30)

Ported: facts (owner filter, review, teach, receipt with Undo, forgotten), pages (list, editor, versions with restore), the
force-directed memory map. 108 tests under `screens/memory` (5 files), 4 in `packages/client`. Nothing run in a window.
Routes under `memory/*`: index, `map`, `pages`, `pages/new`, `pages/:id`.

Decisions it made (review):
- **Editor: Tiptap (ProseMirror)**, since `write.rs` says its output matches Tiptap's. Markdown goes through a TypeScript port of
  `crates/zorel-markdown` (`markdown.ts`: model, parser on `mdast-util-from-markdown` with GFM strikethrough, table, task list,
  footnote; canonical writer). The Rust round-trip corpus passes (48 tests) and again through the editor schema. HTML,
  footnotes, tables and images stay as source so saving never drops them.
- **Map: hand-written SVG, not `FlowCanvas`** (no node click/selection, per-point look, dashed bridges or force layout in
  FlowCanvas); the GPUI force simulation was ported unchanged.
- Dependencies added to `apps/desktop-tauri` (now `apps/web`): `@tiptap/*` (react, core, pm, starter-kit, link, code, list-item),
  `mdast-util-from-markdown`, four `micromark-extension-gfm-*`, four `mdast-util-gfm-*`, `@types/mdast`, and
  `react-aria-components` imported directly (same version as `packages/ui`; the screen uses Tabs and Menu primitives).

Open: facts and pages lists are not virtualized (all rows in the DOM; not timed with 500 facts); `useResource` reloads only
on list changes, so the map remounts per owner tab and pages reload after our own writes (the engine has no "pages changed"
notice); the Rust `editing.rs` / `invariants.rs` caret tests are replaced by the corpus tests (ProseMirror owns the caret).

## Settings part A slice (done 2026-11-30)

Ported: settings shell (route `settings/*`, `:section/*`, search with match counts and row anchors), General (language,
startup, agents at once/per chat, backup models embedded from part B, memory model, updates), Your day, Appearance (route
only, dark only), Providers (list and provider page with sign-in steps), CLI, Suggestions, Storage (export/import), Audit.
`OwnComputer` and `ComputerApps` are exported controlled components for the agent page's Tools tab (not shown in Settings,
as in GPUI). 38 Vitest in its two files, 5 in `packages/client`. Nothing run in a window.

Rust shell commands needed (called through `screens/settings/shell.ts`; a missing command rejects, the control falls back to
its default or disabled state): `app_version`, `check_updates`, `open_at_login_get/set`, `keep_awake_set`,
`notify_prefs_get/set`, `notify_test`, `notify_chime`, `notify_system_settings_available/open`, `open_external` (http and
https only, checked again in Rust), `pick_folder`, `workspace_export` (save dialog + GET `/api/workspace/export`, a binary
route outside `HttpApi`), `workspace_import` (file picker + POST `/api/workspace/import`), `app_icon(path)`,
`is_team_server`. API keys go to the engine (`PUT /api/keys/:name`), which owns the keychain.

For other slices:
- Shell: call `applySavedAccent()` from `screens/settings/accent.ts` at app start.
- Chat: read `liveStepsFolded()` from `local-prefs.ts`.
- Home: may import `screens/settings/your-day.tsx` instead of porting Your day again.
- Agents Tools tab: import `OwnComputer` and `ComputerApps` from `screens/settings/computer.tsx` / `computer-apps.tsx`; this closes
  the agents slice's "own computer" gap.
- Shared UI added: `settings.tsx` (`SettingsGroup`, `SettingRow`, `Meter`, `Note`, `ConfirmDialog`) and `segmented.tsx`.

Not ported: the GPUI date-range popover (audit uses two native date inputs), the section counts for Connectors and Skills; the
memory-model picker and the time-zone select are plain Selects; provider logos are initials (HACK). Provider logo assets are
needed in the app (also noted by the composer slice).
Known failing at that moment: part B's Processes test ("destroy is not a function") and type errors in other slices.

## Settings part B slice (done 2026-11-30)

Ported: all nine sections of `screens/settings/sections-b` (team, phone, connectors, skills, processes, channels, places,
backups). `sectionsB` is exported in menu order; `backups` is `embedded` in General; `places.tsx` exports `AddServerDialog` for the
sidebar place picker; `FailoverEditor` is exported from `backups.tsx` for the agent page. 54 Vitest in `sections-b`, client
tests green. Nothing run live. `settingsB.ts` was renamed to `settings-b.ts` (kebab-case), with the import in `index.ts` fixed.

Rust shell commands needed (`sections-b/shell.ts`; an unimplemented command rejects and the screen shows its failed state):
`team_device`, `team_pairing({name})`, `places_check_server({origin, fp})`, `places_pair({origin, code, person, fp})`
(keeps the key in the keychain; rejects with `nameNeeded`, `wrongServer`, `notAServer` or `refused`), `read_skill_file({path})`
(only paths the engine listed as skills). Phone reads as desktop mode until `team_device` exists (`HACK:` in `phone.tsx`).

Routes it assumes (confirm in the shell): `/chat/:id`, `/settings/connectors`, `/settings/providers/<provider>`.
Dependencies added: `uqr` (QR as SVG, MIT), `react-markdown`.
Missing: the workspaces' engines group in Processes (needs the shell's workspace list and start/stop); connector tiles are initials
(no brand logos). `used-by.tsx` may duplicate the agents slice's "Used by" field: extract at the second copy.

## Chat side panels slice (done 2026-11-30)

Ported: the right panel (tabs, Changes with diff-line comments, Members, Worktrees, Files with tree/edit/find, Git, Terminals
on xterm.js, shared Browser), the header processes popover, the member picker and the pinned-tabs strip. 37 Vitest under
`screens/chat/panels`, 50 in `packages/client`. Nothing run (no app, no socket).

Entry points for chat core (all from `screens/chat/panels/index.tsx`):
- `<Panels chatId turns onAddToChat onClose request? workingAgentId? onBrowserFullExit? room? />` (`turns`: `ChangedTurn[]` built
  from replies that changed files; `request.seq` must change on every ask; kinds `tab`, `turn`, `page`, `browser`, `shell`).
- `<ChatProcesses chatId agentName refreshKey onSeeAll />`, `<MemberPicker chatId ctx onSession onChanged />` with `ctx` from
  `useChatContext(chatId)`, `<PinnedTabs chatId onOpenTab onShowShell />`.

Rust shell bridge needed (`screens/terminal/socket.ts`, called through `tauriSocketBridge`): the page cannot hold a WebSocket to
the engine. `engine_socket_open { path, onEvent: Channel } -> id` (`path` is an engine path starting `/api/` with its query:
`/api/terminals?chat&cols&rows[&session|&run|&agent]` and `/api/browser?chat`; Rust adds the secret and Origin; events
`{kind:"open"}`, `{kind:"text",text}`, `{kind:"binary",bytes}`, `{kind:"close",code|null}`), `engine_socket_send { id, text }`,
`engine_socket_close { id }`. Reconnect (5 retries, +500 ms each) and "4000 means the shell ended" stay in TypeScript.

Also for the shell: an opener for external links (`window.open` HACK today).
Dependencies added: `@xterm/xterm` ^6, `@xterm/addon-fit` ^0.11.
Left out: the editor is a plain text area (no syntax colours: a code editor widget is the upgrade), the file tree is not
virtualized, the member picker shows the raw model id, the "save unsaved files before leaving the chat" prompt is chat-level
(chat core), the browser `viewport`/`take` are unused as in GPUI.
Catalog bug found: `explorer.unsavedTitle` still has Rust-style `%{name}` and breaks `t()`; a local message replaces it. Fix in the
catalog when `packages/i18n` is regenerated for the new app (there may be more such keys: check with a grep for `%{`).

## Tasks + agenda slice (done 2026-11-30)

Ported: Tasks (tabs, list and board with the horizontal-row/vertical-per-column scroll, drag rules, new task dialog, suggestions
with meeting marks) and Agenda (Hoje, Semana, Mês; routine blocks; next-meeting strip; Google client setup and sign-in states). 85
Vitest in the two folders, 63 in `packages/client`. Time zones use `Intl` with an explicit zone (no Temporal), all DST tests kept
(São Paulo, Lisbon). Nothing run in a window.

Notes: routine blocks navigate to `/routines/:id` (routines slice handles it); Month view and a keyboard mark-done/reopen button on
board cards are additions to GPUI; `subscribeStatus` has no snapshot, so the status map builds from the live stream; `calendar.ts`
ports all of `calendar.rs` for other slices; added texts live in each screen's `messages.ts` (merge into the catalog later);
`agenda/external.ts` calls `open_external` and falls back to `window.open`. Shared `PillSelect` added (kebab-case).
Found: `packages/ui/src/index.ts` still had export lines pointing at PascalCase files and a duplicated `Segmented` line: integration
must clean it.

## Routines + flow editor slice (done 2026-11-30)

Ported: routines list (week and agenda views), row actions with Undo, week view (drag to move a simple schedule's cron, click a
half hour to create), routine sheet with history, and the flow editor (list and canvas views, all trigger kinds, tool picker,
args as form or JSON, step references, retries, condition, Ask me, tests, delivery card, live validation, FlowInvalid and
FlowConflict handling, kept drafts, run trace polling every 2 s). 45 Vitest in `screens/routines` + `components/flow-canvas`, 63 in
`packages/client`. Nothing run in a window. Pure rules ported with tests: week, agenda, flow model/rules/draft/delivery/keep.

`components/flow-canvas.tsx` extended additively (new optional props: `renderNode` with `data.handles`, `onNodesMoved`,
`onConnectHandles`, `isConnectionValid`, `onSelectionChange`, `onNodeOpen`, `onNodesDelete`, `controls`, `fitKey`, `label`).

Inner routes under `routines/*`: `/routines`, `/routines/new` (`?agent=ID`, `?day=0-6&minutes=N`), `/routines/:id`,
`/routines/:id/runs/:runId`. Paths it links to: `/chat/:id`, `/agents/:id`, `/inbox`, `/settings`.

Needs: a shell call returning the engine's base URL (Copy call address copies only `/api/hooks/<token>`, `HACK` in
`agenda-list.tsx` and `step-fields.tsx`).
Left out: JSON-mode underline/hover on keys, canvas and week-block context menus, virtualization of history/agenda, native
time/date inputs instead of GPUI's 15-minute lists.
Reported a failing test: `src/components/Chart.test.tsx` (a PascalCase leftover) failed because of the duplicated `Segmented`
export in `packages/ui/src/index.ts`; the index is clean now (check the leftover file name at integration).

## Usage + projects + onboarding slice (done 2026-11-30)

Ported: Usage (hero with day chart, by agent with month pace, subscriptions and account sheet, by model/project, top replies),
Projects (list, page with Overview, Agents, Tools, People on team servers), Onboarding (all steps, Enter/Back machine, template
keywords in both languages, trust levels). 77 Vitest in 7 files, 63 in `packages/client`, 6 in `packages/ui`. Nothing run.

Shared: `Chart` and `ProgressMeter` in `packages/ui` (named `ProgressMeter`, classes `.zr-pmeter*`, because `settings.tsx` already
exports `Meter` with `.zr-meter`: **unify them at integration**).

Needs from the shell (marked HACK): a folder picker (work folder is a typed path; no browse button on the project page); an opener
for system URLs (`window.open` does nothing inside Tauri: sign-in URL, macOS Accessibility page); preferences in localStorage
(`zorel.personName`, `zorel.firstRunSkipped`, `zorel.openAtLogin`) should move to the shell's store; brand marks are letter tiles.
Left out: the add-project dialog (folder browser, git clone: belongs to the shell/sidebar), the onboarding orbit backdrop and
travelling face, the project "Files" tab (GPUI has only Overview, Agents, Tools).
Contract gaps worked around with local schemas: `TopTurn`, `UsageRow`, `/api/team`, `/api/team/projects/:id/members`.

Routes it navigates to (confirm in the shell): `/settings/providers[?provider=<id>]`, `/settings/servers?invite=<link>`,
`/?project=<id>`, `/?agent=<id>`, `/agents/new?project=<id>`, `/agents/builder[?project=<id>]`, `/chat/<id>`, `/agents/<id>`.

## Shell + home + inbox slice (done 2026-11-30)

Ported: the frame (`app.tsx` now; `Frame` with sidebar, back/forward strip, screen, palette), `ShellProvider`/`useShell` (chats,
projects, agents, teams, models, tasks, statuses, approvals: the chat slice should reuse it instead of subscribing again), the
sidebar (places, projects, channels, status dots, folded rail, drag reorder, full keyboard), the palette (Mod+K), shortcuts (Mod+K,
Mod+B, Mod+N, Mod+,), the inbox with `ApprovalCard` (exported for chat reuse), and Home. 113 Vitest in 20 files, 67 in
`packages/client`. Nothing run.

Not done: **multi-engine places** (UI and new-workspace dialog done, TODO marked in `places.tsx`: provide a `PlacesContext` with
real `places`, `switchTo`, `create`, `connectServer`; edit/remove workspace, forget server, reachability dots, Mod+1..9 and
`/api/workspace/bundle` not ported); sidebar foot (usage popover, pause: `sidebar_foot.rs` was not assigned); Home composer is a plain
text area (swap in the chat slice's `MessageBox`); team-server "who takes part" in `channel-new.tsx` needs `people` and `me`
(`/api/team` not in the contract); palette does not list Settings rows; name/prefs in `localStorage` (`zorel.prefs`, HACK); inbox not
windowed; sidebar tooltips are native `title`.

Routes it guesses: `/?project=<id>`, `/chat/:id?at=<messageId>`, `/agents/new`, `/agents/builder`, `/memory/pages`,
`/settings/skills`, `/routines/:id/runs/:runId`, `/projects/:id`.
Shared UI added: `CheckList` (already in the index).

## Chat core slice (done 2026-11-30)

Ported: chat screen (`chat/:chatId`, `?at=<messageId>`), virtualized transcript, streaming (`use-chat-log.ts` folds `subscribeChat`
with the contract's own `reduceChat`), markdown with streaming blocks, all row types, trace overlay, find in chat (new: GPUI has none),
context meter, rewind/undo dialogs, crew drawer, resume/waits area; integrates `Composer`, `PendingTray`, `Panels`, `MemberPicker`,
`ChatProcesses`, `useChatContext` and `ApprovalCard`. 121 tests under `screens/chat` (15 files), 67 in `packages/client`. `engine.chats.logic`
re-exports the contract's pure folds so components never import `@zorel/contracts`. Dependencies added: `@tanstack/react-virtual`,
`remark-gfm`.
Left out: live browser picture (needs a binary engine call), attachment viewer, other people's messages in shared channels (needs
`me` and the people list from the team session), Builder "Edit first" drawer and per-agent overrides, memory chip Move, approval-gone
line, agent copies row. The catalog's `memoryChip.notesOf` uses `%{name}`.
The header is drawn inside the chat screen. `types.ts` imports types from `@zorel/contracts` (type-only): re-export them from `packages/client`.

## Front gaps A (done 2026-11-30)

Home now uses the composer's large `MessageBox` (project select, who answers, `ModelPicker` in `bar`; `@` and `$` completions; attachments via
`uploadFile`; send follows `home.rs`: join agents named with `@`, create the chat with model/account/effort/`modelPinned`, upload, send;
failures keep the text and files). `/?project=<id>` and `/?agent=<id>` work on Home. `@zorel/client` re-exports the contract types
(`packages/client/src/types.ts`); a test fails if a screen or shell file mentions `@zorel/contracts`. Local duplicates of fixed catalog keys
removed. Sidebar foot ported (usage popover, pause) with a shared `Popover` and `Tooltip` on its icon buttons.
Left: sidebar row tooltips (rows are roving-tabindex divs; a sidebar refactor), the "all agents paused" banner with Resume (shell frame),
the update rail mark, live pause changes from other devices. The agents slice's "Chat with" still posts a chat instead of linking to
`/?agent=<id>`.

## Rust R2: OS integration (done 2026-11-30)

Implemented in `src-tauri/src/os.rs` and the new `src/shell/` folder: `app_version`, `check_updates`, `open_at_login_get/set`,
`keep_awake_set`, `notify_prefs_get/set`, `notify_test`, `notify_chime`, `notify_system_settings_available/open`, `open_external`
(http/https only, re-checked), `pick_folder` (`rfd`), `app_icon`; plus new commands the page does not call yet: `notify_show`,
`unread_set`, `link_take`, `update_install`, `quit_now`; events `zorel://link` (then call `link_take`) and `zorel://update` (version).
Also: login item (LaunchAgent / XDG autostart / Windows Run, started with `--hidden`), keep-awake, single instance (deep-link feeds
the first window), `zorel://` scheme, macOS app menu as GPUI `menus.rs`, tray on Windows/Linux, close hides the window. 30 tests, clippy
clean for the bin. Nothing exercised on a real system; Windows/Linux paths compile only under `cfg` and were not built.

Owner decisions: (1) macOS has no menu-bar tray (Dock badge instead, as GPUI); (2) Quit exits at once: the "Quit Zorel?" question has no
React dialog yet; (3) ⌘, and ⌘N menu accelerators send a synthetic keydown that `frame.tsx` handles (better: the page listens to an
event); (4) the Servers submenu is not ported (places belong to R3); (5) the macOS menu language comes from `LANG`, so it shows English
from the Dock (read `AppleLanguages`). The macOS login-item file is `dev.zorel.desktop.plist`, shared with the GPUI app.

Updater set-up the owner must do: `bunx tauri signer generate -w <file>`; secrets `TAURI_SIGNING_PRIVATE_KEY` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` in the packaging job; build-time `ZOREL_UPDATE_URL` (feed) and `ZOREL_UPDATE_PUBKEY`; `bundle.active`
and `bundle.createUpdaterArtifacts: true` when packaging; the feed is a static `latest.json` (`version`, `notes`, `pub_date`, `platforms`
with `signature` and `url` per `darwin-aarch64`, `darwin-x86_64`, `windows-x86_64`, `linux-x86_64`). Without them: `noFeed` installed,
`unsupported` in debug. Replaces the Velopack feed.
Dependencies added: `tauri-plugin-{single-instance,deep-link,updater,notification,opener}`, `keepawake`, `starship-battery`, `base64`,
`winreg` (Windows). `tauri-plugin-dialog` is NOT used (its `rfd` 0.16/0.17 need gtk-sys 0.18, which cannot share a build with tauri's gtk 0.19;
R3's `rfd` 0.18 is used). `cargo deny` was not run on the new trees.

## Rust R3: team servers, places, workspace export (done 2026-11-30)

Real commands in `src-tauri/src/team.rs` and `places.rs`: `is_team_server`, `team_device`, `team_pairing`, `places_check_server`, `places_pair`
(checks the server first so the code is never sent to a wrong or unreachable server; verifies the server's signature and fingerprint; saves the
key in the keychain; registers the place in `servers.json` in the config folder, the GPUI app's shape), `read_skill_file` (only an exact absolute
path the engine listed at `GET /api/skills/files`, no `..`, symlinks resolved, regular file, 1 MiB cap), `workspace_export` (save dialog, streamed to
a `.part` file renamed on success), `workspace_import` (file picker, upload). 12 unit tests in the two files, 53 in the crate. Keychain and network are
behind a private `Link` trait with a fake for tests.
Dependencies: `serde`, `reqwest` 0.13 (rustls), `rfd` 0.18 (no `tauri-plugin-dialog`: its `rfd` pulls gtk 0.18, which conflicts with tauri 2.13's gtk
0.19), `dirs` 7, `tempfile` (dev).
Open: (1) `rfd` dialogs have no parent window (on macOS they may not attach as sheets); (2) `workspace_import` reads the file fully into memory;
(3) `places_pair` registers the place and sets `last` but does not switch the running engine: R1's engine is fixed at start, so switching must be done by R1
or by the page's `onAdded(origin)`; (4) `team_pairing` and `is_team_server` return real values only once the engine bridge can hold a team-server device
credential (today it holds only the secret credential).

## Rust R1: bridge and engine start (done 2026-11-30)

`src/engine_process.rs` (port of the GPUI `Launch::dev/packaged`: per-launch secret on stdin, `ZOREL_PARENT_PID`, `ZOREL_SESSION_STDIN=1`, free
`PORT`, own process group, `ZOREL_HOME`, ready = any status but 404 within 120 s, SIGTERM to the group on Unix), `Engine::start()` (env override
`ZOREL_ENGINE_URL`/`ZOREL_ENGINE_TOKEN` still attaches to a running engine; otherwise packaged server, else the checkout's under bun; a failed
start is the error every command returns; stopped from a `RunEvent::Exit` handler), `engine_status` returns only `{connected}` (the page gets the
URL only through `engine_base`), `engine_upload` (raw body, headers `x-chat-id` letters/digits/`-`/`_`, `x-file-name` URI-decoded, `x-file-type`),
`engine_socket_open/send/close` (dumb pipe over tokio-tungstenite; path must start with `/api/`; rejects `//`, `..`, `\`, `#`, whitespace, control
characters, any scheme or host; secret from `Http::socket`, `Origin` = the engine's base URL; one `close` per socket), `dragDropEnabled: false`.
53 tests in the crate (11 of R1's, including a fake WebSocket server that checks the secret and Origin and closes with 4000), clippy clean.
Open: start blocks window creation until the engine is ready (up to 120 s on a first keychain prompt: move it into `setup` with a loading state);
binary frames cross the Channel as a JSON number array (use a raw-bytes channel if the terminal feels slow); per-workspace engines are not launched
(`Launch.home` is ready); the Unix group SIGTERM was never run against a real engine. R3's open item 3 (switching the running engine after
`places_pair`) is R1's engine being fixed at start: needs an `Engine` that can be replaced.

## Front gaps B (done 2026-11-30)

Shared-channel people (byline and initials avatar for others' messages on a team server; "{name} continued"), Builder "Edit first" (modal sheet with the
model picker and the reach editor) and per-agent overrides on Create, memory chip Move (`engine.chats.moveMemory`), approval-gone line
(`isApprovalGone`), agent copies row (Merge/Discard), attachments (thumbnails with viewer, chips), and virtualization via the new shared
`components/virtual-rows.tsx` (plain up to 40 rows) for memory facts and pages, inbox, routines agenda and history, and the file tree, each with a
test that 500 rows mount only the visible ones. 411 Vitest in 56 files (chat, memory, inbox, routines, components, shell), 69 in `packages/client`.
Needs from the Rust shell: `engine_download { path }` (bytes of a GET route behind the secret) and `open_attachment { id, name }` (save a copy in the
temp folder and open with the system app); until then images are chips and Open original fails (HACK in `chat/attachments.ts`).
Not done: the live browser picture in the chat (a binary call).

## Server: web access, spec 037 (done 2026-11-30)

See `specs/037-web-access/spec.md` (D1-D13, threat model). Server mode only (desktop mode untouched): static serving from `ZOREL_WEB_DIR` with SPA fallback,
CSP and traversal protection; e-mail and password through Better Auth with no open registration (`/join` redeems an invite with name, e-mail and
password; the first owner uses the `zorel-server pair` code; invites can be bound to an e-mail); password 12-128 characters with a common list; same
answer and timing for unknown e-mail and wrong password; per-e-mail and per-address limits with audit; cookie `__Host-zorel_session` (https) / `zorel_session`
(localhost http), HttpOnly, SameSite=Strict, 12 h idle, 7 days absolute; CSRF header `x-zorel-csrf: 1`, `Sec-Fetch-Site`, Origin allow-list
(`ZOREL_ALLOWED_ORIGINS`, `*` refused); reset without SMTP via the admin-issued member code on `/reset`; password and e-mail changes through our own
endpoints needing the current password; every browser sign-in is a device of kind `browser` (listed with desktop and phone, renamable, revocable,
ended by logout/password change/member removal). 621 server tests pass, `bun check` clean. Migration `20261130145626_nice_puppet_master`; contract
`DeviceKind` gained `browser`.
Owner decisions open: (1) browsers can approve agent actions without a signature (key-bound devices must sign): refuse or sign-gate?; (2) people invited
through the app keep a placeholder e-mail (Better Auth requires one); (3) lifetimes and the 12-character minimum are the agent's picks; (4) the login pages
are English only; (6) no test opens a terminal socket; (7) `ZOREL_ALLOWED_ORIGINS` does not enable cross-origin API calls (no CORS headers).
Needed by the React app for the web (spec 036 phase 5): fetch with `x-zorel-csrf`, a WebSocket to `/rpc`, a redirect to `/login` on 401.

## UI split for the web, D10 (done 2026-11-30)

`apps/web/src/platform/` (`types.ts` Platform interface with `call`, `openChannel`, `supports(feature)` and `UnsupportedError`; the Tauri implementation is `apps/web/src/platform/tauri.ts`;
`web.ts` mapping every command the UI calls to a browser implementation; `index.ts` with `setPlatform`). The seam files go through `platform`;
`tauri-transport.ts` is now `platform-transport.ts` and `tauriSocketBridge` is `platformSocketBridge`; a test (`apps/web/src/no-tauri-import.test.ts`) fails if any file in `apps/web` mentions `@tauri-apps`. `packages/client/src/web-transport.ts`: fetch with same-origin credentials and `x-zorel-csrf: 1` on non-GET, 401 to `/login`,
the RPC JSON envelope by hand (parity with `rpc.rs`), one socket to `/rpc` with acks, reconnect with backoff, a ping every 20 s. Controls the web
cannot do are disabled or hidden with a reason; entry `apps/web/src/main.tsx` + `apps/web/index.html`, `bun run build:web` into `apps/web/dist` (set `ZOREL_WEB_DIR=apps/web/dist`).
742 Vitest in 97 files, 78 in `packages/client`, both builds. Web cannot: open at login, keep awake, updates, tray, places, pairing another device,
native folder picker (typed path), read a skill's file from this computer, computer-app icons, the system notification settings page; "Open original"
becomes a download.
Open: the phone section on the web needs an engine route a browser session can use to make a pairing code (none in spec 037); GET attachment and
workspace export/import routes are assumed to accept the cookie session (a download link cannot send the CSRF header; GET does not need it); the web
chunk is 1.36 MB (418 KB gzip), no code splitting yet; the web shows `package.json`'s version (0.0.0).
The engine's CSP already has `img-src 'self' data: blob:` (the agent's CSP concern did not apply).

## End-user validation of the web build against a real server-mode engine (2026-11-30)

Throwaway engine (`ZOREL_SERVER=1`, temp `ZOREL_HOME`, `ZOREL_WEB_DIR=apps/web/dist`, Ollama pointed at a closed port), driven by headless Chromium:
owner sign-up through `/join`, every route, a chat send from Home, the tasks board, all settings sections, an agent page, a new routine, devices and
logout. What worked: sign-up and sign-in, 11 routes, the chat flow (user bubble with the `@Duda` chip, reply row with "1 call, 1 error", the failure card
with "Use another model" and "Try again", the sidebar status line), the tasks board scrolling as one row with filters pinned, every browser sign-in listed
as a `browser` device, logout ending the session (401 after) and redirecting to `/login`.
Defects found by actually using it, all fixed with a test:
1. **Nobody could sign in or sign up through the browser forms:** the engine's own pages sent `Referrer-Policy: no-referrer`, which makes a browser send
   `Origin: null` on a form POST, and the Origin check answered `wrong_origin`. The pages (and the app) now send `same-origin`.
2. **Every screen reading `/api/models` failed to decode** (`name: null`): Effect's JSON turns an absent optional field into `null`; the client now decodes
   through `Schema.toCodecJson` (one place, all screens).
3. **Any chat without a project failed on ACP engines (Ollama, Gemini, OpenCode, Antigravity) with a misleading
   `ENOENT ... posix_spawn '/usr/bin/sandbox-exec'`:** the working folder `<data>/runs/<chat>` was never created (claude-sdk and codex create it). `acp.ts` now does.
4. **Settings > Phone returned 404 in a browser:** it read the desktop's `/api/phone/devices`; it now decides desktop versus team from `is_team_server`.
5. **Home composer:** the project and model pickers stacked vertically; the bar slot is now a flex row.
6. **The Tauri app did not start at all:** `plugins.updater` was missing from `tauri.conf.json`, and the plugin reads it at startup
   (`PluginInitialization("updater", ... expected struct Config)`). Added `{ "pubkey": "", "endpoints": [] }`; the feed and key still come from the build.
7. A time-of-day test in the agenda (`the strip steps through the meetings`) failed after 13:00; its meetings are now relative to now.

Tauri window, run against a throwaway desktop-mode engine (`ZOREL_ENGINE_URL`/`ZOREL_ENGINE_TOKEN`, phone link off): after fix 6 the app starts and stays up; the
window renders the Home in the system language (pt-BR) with the macOS app menu, the project and "2 agents on your team" read from the engine through the Rust
shell (so the IPC and `zorel-wire` path works). Not exercised: clicks and typing inside the Tauri window (the Accessibility permission is denied here), the
engine's start by the shell (an engine was already running), the tray, notifications, the updater, team pairing, Windows and Linux, a real provider, a real phone.
