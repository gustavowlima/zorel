# Parity: what the native client carries that the web app must take on (native → web)

Inventory, 2026-11-16, of apps/native/src (GPUI, working tree including uncommitted work) against apps/web/src. Use it
to move the desktop app onto the web app in a desktop shell. N = apps/native/src/, W = apps/web/src/, D = apps/desktop/src/.
Class: DESIGN = visual, layout or motion; FEATURE = behaviour; SHELL = something the desktop shell must provide.
Size: S ≤ ½ day, M 1–3 days, L about a week. "Keep" rows are web features native never had. Do not lose them.
Every row was checked in code. Corrections to memory/desktop.md:
- The OS webview ("Your browser", wry) was removed (commit 1c22c3a) because it took the window's keyboard focus.
- Needs you went back to "Pending / Pendências" (commit 817629f); native and web match.
- Empty-state scenes are the same on both sides.

## 1. App shell and window strip

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 1.1 | The title strip (44px) sits only over the content card. The sidebar runs to the top of the window. The card's top edge lines up with the logo row. Web has a 48px TitleBar across the whole window | N/ui/header.rs:10-18, app.rs:596-605 | W/features/sidebar.tsx:786 (TitleBar), App.tsx:102, ui/layout.tsx:16 | DESIGN | M |
| 1.2 | The card floats inside the frame: 8px right/bottom margin, all corners rounded 16, 1px border. Web's card runs to the window edge and is rounded on the left only | N/app.rs:1038-1050 | W/App.tsx:119 | DESIGN | S |
| 1.3 | Strip API: title + context (project, branch), quiet page tabs on the right, trailing actions; inset past the traffic lights when the sidebar is folded. Each page's tabs move from the page into the strip (Inbox, Agent page, Memory, Project, Usage, Routines Week/List, routine List/Flow) | N/ui/header.rs:21-93, app.rs:780-900 | W/ui/layout.tsx (PageHeader), every page | DESIGN | M |
| 1.4 | No subtitle line above the content. Settings sections start with their content (no intro paragraph) | memory desktop.md:48 | W/ui/layout.tsx, settings.tsx | DESIGN | S |
| 1.5 | Glass frame: the window opens blurred (macOS, Windows). The frame, sidebar and splash paint bg_glass; card and menus stay opaque. Linux stays opaque | N/theme/mod.rs:24-40 | D/main.ts:155-165 (vibrancy/backgroundMaterial), W/App.tsx:101, styles.css:98 | SHELL+DESIGN | M |
| 1.6 | Traffic lights at (22, 15), level with the title and the sidebar's icon column. Electron uses (18, 18) | N/app.rs:1116-1118 | D/main.ts:164, servers.ts:74 | SHELL | S |
| 1.7 | Minimum window 960×600 (Electron 800×560). The sidebar folds to the rail below 900px (same as web) | N/app.rs:1122 | D/main.ts:159 | SHELL | S |
| 1.8 | Every screen fades in and rises 6px on navigation (PAGE_MS 180, keyed by route) | N/app.rs:1060-1066, ui/motion.rs:29 | W/App.tsx | DESIGN | S |
| 1.9 | Paused notice on top of every screen: wait_soft strip, warning Pause icon, Resume with a Play icon, top corners rounded | N/app.rs:1002-1036 | W/App.tsx:120-128 | DESIGN | S |
| 1.10 | Full-window layer covers the window. Its first row is a draggable title strip inset for the traffic lights; Esc closes. Used by the image viewer, the browser full screen and the file editor | N/ui/layer.rs:1-69 | W/ui/image-viewer.tsx, features/browser.tsx, workspace.tsx | DESIGN+SHELL | M |
| 1.11 | macOS menu: Settings… ⌘, and a Chats menu with New chat ⌘N. ⌘K and ⌘B are bound globally | N/shell/menus.rs:31-95 | D/main.ts:379-388 + IPC → W/App.tsx | SHELL | S |
| Keep | Back/forward in the title bar; light theme + theme choice; offline banner with retry; Electron's text-only right-click menu | W/sidebar.tsx:792, styles.css:212, App.tsx:129 | — | — | — |

## 2. Sidebar

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 2.1 | Head = logo, "Zorel", Search icon (palette), Pause/Resume, fold. There is no separate SearchBar row, and Pause moves out of the foot | N/screens/sidebar.rs:746-761 | W/features/sidebar.tsx:105-125,405 | DESIGN | S |
| 2.2 | Foot = place picker (always shown, opens upward), Usage, Settings. Folded: picker, usage, pause and settings stack in a column | N/screens/sidebar.rs:142-216, sidebar_foot.rs:77 | W/server-picker.tsx:41, sidebar.tsx:107,404 | FEATURE | M |
| 2.3 | The picker's "Add a server…" opens a dialog: address or invite link + one-time code (+ name for an invite) | N/screens/settings/places.rs:108-123 | W/server-picker.tsx, desktop-servers.tsx | FEATURE | M |
| 2.4 | Rows 32px (CONTROL_H). Rail items are 32px squares with 12px sides. Web uses 36/40/58px rows and a 40px rail | N/screens/sidebar.rs:47-52 | W/ui/nav.tsx, sidebar.tsx | DESIGN | S |
| 2.5 | A chat row always shows the face of the agent who worked last. MessageCircle only if no agent ever worked | N/screens/sidebar/rows.rs:179 | W/sidebar.tsx (ChatItem) | DESIGN | S |
| 2.6 | A project's chats sit flush with the project, with no tree trunk or elbow (owner's choice). Empty projects show nothing under them | N/screens/sidebar/rows.rs | W/ui/nav.tsx (NavTree) | DESIGN | S |
| 2.7 | Live drag reorder: the list reorders while dragging; other rows slide (320ms); a ghost (mark + name) follows the pointer; the empty slot stays open; rows swap only past the neighbour's middle; hover grip at the row edge | N/ui/reorder.rs:1-141, screens/sidebar/reorder.rs:23-70 | W/ui/sortable.tsx, ui/nav.tsx | DESIGN | L |
| 2.8 | The places (Home, Pending, Agents, Routines, Memory) reorder by drag; the order is saved in prefs.places | N/screens/sidebar.rs:46 | W/sidebar.tsx:41-74 | FEATURE | M |
| 2.9 | Sections and projects open with a measured-height spring and keep side room so the grips aren't clipped | N/ui/collapse.rs:1-77 | W/ui/motion.tsx (Fold) | DESIGN | S |
| 2.10 | ⋯ hover controls stay mounted (opacity fade), so the menu survives the pointer leaving the row. hover_beside keeps the trailing detail visible | N/ui/nav.rs | W/ui/nav.tsx | DESIGN | S |
| 2.11 | New project: a segmented choice for where the files live (nowhere yet / a folder / a git repository). A repository takes a URL plus "clone into" (picker appends /<repo>). The engine's refusal shows inline, and the dialog stays open while cloning | N/screens/sidebar_actions.rs:148-260,368-392 | W/features/project.tsx:30 (NewProjectButton) | FEATURE | M |
| 2.12 | Folder browser through the engine (GET /api/folders), so it also works on a team server. On a server the path is typed and only https clones are allowed. Web already has the browser itself | N/ui/folder_browser.rs:1-106 | W/features/project.tsx:55-175 | FEATURE | S |
| Keep | UpdateCard/UpdateItem; "Project settings" in the project menu; ServerLine "On host" with the way back; tree keyboard nav | W/sidebar.tsx:175,485, server-picker.tsx:122 | — | — | — |

## 3. Splash and first run

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 3.1 | Splash: orbits open out of the centre; the 96px mark draws itself (~1 s), then turns half a turn at a time while busy (no separate loader). Text: "Starting Zorel…" or the server's name. A failure shows actions | N/app.rs:610-690,1074-1093, ui/mark.rs:1-66 | W/features/loading.tsx, ui/logo.tsx | DESIGN | M |
| 3.2 | A team server this app isn't signed in to shows the splash with "Type a code" (opens the add dialog with the address) | N/app.rs:693-718 | W/loading.tsx + shell bridge | SHELL | M |
| 3.3 | The splash mark carries into the opening at the same size and place. Agents land on the orbits as faces in their hues; the orbits dim behind the steps | N/ui/orbit.rs:1-40, screens/onboarding.rs:378 | W/ui/onboarding.tsx:17-120, ui/orbit.tsx | DESIGN | M |
| 3.4 | Top band: mark + name, step pills (the current one grows), "Set up later". Steps sit in an opaque sheet card. Foot = aside / Back / main (arrow trailing) | N/screens/onboarding.rs:286-370,421 | W/ui/onboarding.tsx:122-185, features/first-run.tsx | DESIGN | M |
| 3.5 | A ready AI row is tinted success_faint with a check that pops in. Rows arrive staggered (enter_after, RISE_MS 520) | N/screens/onboarding.rs:48,753-781 | W/features/first-run-connect.tsx | DESIGN | S |
| 3.6 | Ready screen: the agent's face lands with a bounce on an orbit, which answers with two repeating ripples in its hue | N/screens/onboarding.rs:825-890 | W/features/first-run.tsx:117 | DESIGN | S |
| 3.7 | First run fills the window while the person has no agent; the Builder and Settings routes still open. A team server skips it | N/screens/onboarding.rs, app.rs | W/App.tsx | FEATURE | S |

## 4. Home

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 4.1 | One column on the composer's width (680). Project and "who answers" sit in the composer's bottom bar, not in a row above it | N/screens/home.rs:52-59, composer.rs:163,249 | W/features/home.tsx, composer.tsx | DESIGN | S |
| 4.2 | Count badges beside the greeting (amber = waiting, blue = working) | N/screens/home/sections.rs:66-80 | W/home.tsx | DESIGN | S |
| 4.3 | Skeletons while loading. A failed brief shows Try again. Empty sections hide instead of showing a QuietCard | N/screens/home/feed.rs:1-71, sections.rs:186-193 | W/home.tsx, today.tsx | DESIGN | S |
| 4.4 | "Start here" idea buttons that fill the box when all sections are empty | N/screens/home/sections.rs:33,269-305 | W/home.tsx | FEATURE | S |
| 4.5 | Orbit backdrop with the opening animation and agent faces on the rings | N/ui/orbit.rs:18-40 | W/ui/orbit.tsx | DESIGN | M |
| 4.6 | A failed send keeps the created chat and reuses it on retry (draft_chat) | N/screens/home.rs:56 | W/home.tsx | FEATURE | S |

## 5. Chat, composer, side panel

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 5.1 | Live thinking: "Thinking" + the latest words, then "Thought for Xs" (engine `reasoning` event, which web's reducer ignores). A turn waiting on you shows its face as Waiting | N/screens/chat/live.rs:32,112,196, state/chat.rs:60-202 | W/features/chat.tsx + reducer | FEATURE | M |
| 5.2 | "Use another model" on a failed turn: up to 8 models from OTHER providers; PATCH the chat {model, accountId:null, effort:null}, then retry | N/screens/chat/reply.rs:372-416, chat/send.rs:311-345 | W/chat.tsx (~871-903) | FEATURE | M |
| 5.3 | Stop sits on each live reply row; the composer has no Stop | N/screens/chat/live.rs:166-172 | W/chat.tsx, composer.tsx:242 | DESIGN | S |
| 5.4 | The composer box holds only text, + and send. Model, access and context tools sit UNDER the box and wrap on narrow widths | N/screens/composer.rs:161-163 | W/composer.tsx:233-250 | DESIGN | S |
| 5.5 | The + button is a menu: Attach, Call someone (@), Use a skill ($ chip), Summarize, New chat in project, See what changed | N/screens/composer.rs:393-456, chat/send.rs:73-139 | W/composer.tsx:239 | FEATURE | M |
| 5.6 | Placeholder names who answers ("Message Ana") | N/screens/chat.rs:863-877 | W/chat.tsx, composer.tsx | DESIGN | S |
| 5.7 | Model picker automatic mode: lead's model "recommended", "Back to automatic", "only here", per-family notes | N/screens/model_picker.rs:213-221,514 | W/features/model-picker.tsx | FEATURE | M |
| 5.8 | Per-agent session drawer from the header faces: what the agent is doing now, its replies and live turn here, Make lead / Remove. The member name opens it too | N/screens/chat/crew.rs:10-73, members.rs:228+ | W/chat.tsx (TeamPicker), people.tsx | FEATURE | M |
| 5.9 | Memory chip: Brain mark, "Wants to keep · a fact about you / for project X / in <agent>'s notes", 2-line text, Discard/Keep → "Kept" + Undo. It covers procedures too. Pairs with 8.1 | N/screens/memory_chip.rs:19-79, chat.rs:410-421 | W/features/memory.tsx:331+, chat.tsx:555 | DESIGN | S |
| 5.10 | The chat header has no ⋯ menu; rename and delete live on the sidebar row's right-click | N/app.rs:963-995 | W/chat.tsx | DESIGN | S |
| 5.11 | The chat measures its own width; the side panel's max is room − 420 (web: 70% of the window) | N/screens/chat/side.rs:19,220-233 | W/features/workspace.tsx | DESIGN | S |
| 5.12 | New rows enter with motion; the side panel slides in. Rows change by splicing, so a reader scrolled up is never pulled down | N/screens/chat.rs:618,883-889 | W/chat.tsx, workspace.tsx | DESIGN | S |
| 5.13 | Files: a code editor (tree-sitter, 18 grammars, line numbers, folding) replaces the read-only view | N/screens/chat/files.rs:114-129,840, ui/file_kind.rs | W/features/file-view.tsx (needs an editor lib, e.g. the CodeMirror already used by json-args) | FEATURE | L |
| 5.14 | Files save with ⌘S/Ctrl+S or a button (PUT /api/chats/:id/file; server ready). Dirty dot on the tab, "Unsaved" in the head; closing asks Save / Don't save / Cancel; a full-window button | N/screens/chat/files.rs:211-294,678,751 | W/workspace.tsx, file-view.tsx | FEATURE | M |
| 5.15 | A monochrome icon per file kind; open folders show FolderOpen | N/ui/file_kind.rs | W/ui/file-icon.tsx | DESIGN | S |
| 5.16 | Open an attachment in its system app (copied to temp first) | N/screens/chat/attachments.rs:44-51 | W/chat.tsx:686 + shell bridge | SHELL | S |
| 5.17 | Image viewer and browser full screen on the full-window layer (1.10) | N/screens/chat/attachments.rs:126-177, browser.rs:139,450 | W/ui/image-viewer.tsx, browser.tsx | DESIGN | S |
| 5.18 | Markdown tables: columns sized by the longest cell, frameless hairlines, sideways scroll | N/ui/markdown.rs:428-431 | W/features/chat-markdown.tsx | DESIGN | S |
| 5.19 | One picture-follow loop per browser owner, stopping when no card needs it | N/screens/chat/browser_card.rs:192 | W/features/browser-card.tsx | FEATURE | S |
| Keep | Pinned tabs/shells + GitControl; RunControl; ChatProcesses pill; Failover editor; summary disclosure; deep link at=messageId highlight; memory chip Move scope; AgentCopies; resumeAt banner; queue persisted per chat; `#`/`$`/`/` typed triggers; @ project files; paste/drop files; LimitWindows + sign-in prompts in the picker; context auto-compact line; diff line comments → composer; Files search/rename/trash+Undo/drag/multi-select; terminal splits, run-script, LocalServers, links; code fences with language, Copy, highlighting; PendingTray in the task drawer | W/chat.tsx, workspace.tsx, composer.tsx, diff-view.tsx, queue.tsx | — | — | — |

## 6. Inbox (Pending)

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 6.1 | No Memories tab or memory count: All / Approvals / Questions only. Memories are kept at once | N/screens/inbox.rs:23-27,57-60 | W/features/inbox.tsx:15,25,35,41,215 | FEATURE | S |
| 6.2 | Filter tabs with counts sit in the strip as a quiet segmented control | N/screens/inbox.rs:91-122, app.rs:807 | W/inbox.tsx | DESIGN | S |
| 6.3 | "That's all" footer; skeleton rows while loading | N/screens/inbox.rs:166-196 | W/inbox.tsx | DESIGN | S |
| 6.4 | Approval card: face size by place (34 on Home/Inbox, none in chat); the kind is a quiet pill | N/screens/approval.rs:32-106 | W/inbox.tsx (ApprovalItem), question.tsx | DESIGN | S |
| Keep | Uncertain routine-step ("check") cards; edit an "Ask me" step and "Approve edited" | W/inbox.tsx:16,66,128-176 | — | — | — |

## 7. Agents, agent page, Builder, project

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 7.1 | Agents header: "New agent" goes straight to the Builder (no menu) | N/app.rs:782-792 | W/features/agents.tsx | DESIGN | S |
| 7.2 | Rows: "Provider · Model", hover-only ⋯ beside the detail, a waiting hint in warning colour | N/screens/agents.rs:108-188 | W/agents.tsx | DESIGN | S |
| 7.3 | Agent page header: XL face, name, subtitle; "Chat with X" is the everyday action, swapped for Save while there are edits (+ Unsaved, Discard) | N/screens/agent_page.rs:290-395 | W/features/agent.tsx:143, agent-work.tsx:63 | DESIGN | M |
| 7.4 | Agent page tabs (Work/Profile/Tools/Memory/Activity) in the strip | N/screens/agent_page.rs:400-415 | W/agent.tsx | DESIGN | S |
| 7.5 | Builder proposal "Edit first" opens an overlay drawer: details, model, 3 access levels, Done | N/screens/proposal.rs:276-379, ui/drawer.rs | W/features/builder.tsx | DESIGN | S |
| 7.6 | Project Overview "Who joins the chats": teams and agents as switches, at most 8; a full row says "8 at most" | N/screens/project.rs:143-272 | W/project.tsx:422-448 | FEATURE | M |
| 7.7 | Project People on a team server: member switches in/out; owners and admins "see every project" | N/screens/project.rs:105-141,274-330 | W/project.tsx | FEATURE | M |
| 7.8 | Project shared-browser switch (PATCH sharedBrowser) | N/screens/project.rs:333-360 | W/project.tsx | FEATURE | S |
| 7.9 | Project tabs (Overview/Agents) in the strip; "New chat" in the header | N/screens/project.rs:386-405 | W/project.tsx | DESIGN | S |
| Keep | Agents search + Teams section; New agent menu (With AI/Blank/Import), Export, Watch, gear; manual new-agent form; failover + terms; team membership; archived notice; Activity tab (usage, routines); Memory tab (learns switch, knowledge, skills used-by); Tools tab per-connector levels; Builder powers step, project picker, Change, Not now; project Tools tab, delete, "+N more" | W/agents.tsx, teams.tsx, agent*.tsx, permissions.tsx, builder.tsx, project.tsx | — | — | — |

## 8. Memory

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 8.1 | Learning is kept at once: no approval setting (Settings › General), no Review page select, no agent "learnsReview" hint. The server's consolidate already ignores the preference; remove PUT /api/preferences/memory-approval and the contract with it. Fix knowledge.tsx's "until approved" comment | N/screens/settings/mod.rs (block removed), apps/server/src/chat.ts | W/features/settings.tsx:66-82, memory.tsx:108-150,225, agent-memory.tsx:91,102, knowledge.tsx; server main.ts:978,1155; contracts index.ts:788,1045 | FEATURE | S |
| 8.2 | Facts: an owner with no memories is skipped (web draws an empty card above the EmptyState) | N/screens/memory/facts.rs:272-274 | W/memory.tsx:84,171 | DESIGN | S |
| 8.3 | Facts/Map/Pages switch in the strip, remembered (Prefs.memory_map) | N/screens/memory/mod.rs:139-165 | W/memory.tsx (MemorySwitch) | DESIGN | S |
| 8.4 | Map: a drag ends on release outside the map; a stale point index is guarded after a reload | N/screens/memory/map.rs:533-546 | W/features/memory-map.tsx (pointer capture) | FEATURE | S |
| Keep | Memory reader (versions, diff of an improvement, edit/forget), new fact/skill form, map bridge labels, Pages file hint | W/knowledge.tsx, memory-map.tsx, pages.tsx | — | — | — |

## 9. Routines

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 9.1 | New routine is a draft in the steps editor (Route::RoutineNew), not a dialog. The draft card holds name + agent; trigger, steps and delivery use the editor's cards; a week slot pre-sets a weekly schedule. Create = POST routine → PUT flow (baseVersion null) → PATCH delivery; if the flow is refused, DELETE the routine and show the refusal on its step. Create needs only name + agent (keep web's todo checklist) | N/route.rs:30, screens/routines/create.rs:1-13, flow/editor.rs:215-258,479-580,746 | W/features/new-routine.tsx (retire), flow-editor.tsx (new mode), routines.tsx:107-118,207 | DESIGN+FEATURE | L |
| 9.2 | "Where it runs" opens the delivery card: own chat / a chat (picker of the person's chats; routines' own chats excluded; newest first) / a new chat each time → PATCH runIn/runChatId. Save waits while "a chat" has none picked. **Web has 0 runIn hits**; the contract and server have it (server work uncommitted) | N/screens/routines/flow/delivery.rs:35-48,109-225 | W/routines.tsx or the editor's delivery card, client.ts | FEATURE | M |
| 9.3 | Delivery (tell/where/page/urgent/lookFirst/destinations) is the editor's last card, saved with Save. There is no separate Settings dialog, so the row ⋯ has no Settings item | N/flow/delivery.rs:229-450, routines/mod.rs:397-431 | W/routines.tsx:381-451 | DESIGN | M |
| 9.4 | Flow view: canvas of the steps (crates/flow-canvas). Placed cards with in/out or yes/no handles; drag to move (x/y saved); drag a handle to rewire; Delete removes (not the trigger); Enter or double-click opens; minimap; wheel zoom, trackpad pan, pinch. The inspector (400px) shows the picked step's fields, or the draft + delivery when nothing is picked. List/Flow switch in the strip (Prefs.steps_flow) | N/screens/routines/flow/canvas.rs:1-468, editor.rs:119-122,697; crates/flow-canvas | W/flow-editor.tsx + new flow-canvas (graph lib or own SVG) | FEATURE | L |
| 9.5 | Schedule editor: day chips (Mon first), time Select every 15 min, "cron" escape to raw text. Web shows a raw cron input only | N/flow/fields.rs:514-640 | W/features/flow-panel.tsx:75-76 | DESIGN | M |
| 9.6 | Webhook address `<base>/api/hooks/<token>` + Copy inside the trigger once saved | N/flow/fields.rs:364,376-405 | W/flow-panel.tsx | DESIGN | S |
| 9.7 | Extra watch channels drawn as their own forms ("<trigger>#more<i>") so Form/JSON/by-name apply to each | N/flow/fields.rs:409-495, editor.rs:125-169 | W/flow-panel.tsx:202-226 | DESIGN | S |
| 9.8 | At parity now: per-field arg errors, ids by name, path picker, Form/JSON + lint (N/flow/fields.rs:1097-1451, rules.rs) | — | — | — | — |
| Keep | Flow draft in localStorage + "restored"; new-routine draft + Start over; New routine from the agent page; test trigger before the routine exists; history "Show more"; row hint "watching <tool> on <server>"; date min=today; server error text; picker "fix" button | W/flow-editor.tsx, new-routine.tsx, routines.tsx, tool-picker.tsx | — | — | — |

## 10. Settings

Native order: General, Team (team server only), Phone, Providers, Connectors, Skills, Appearance, Channels, Processes,
Storage, Audit (N/screens/settings/mod.rs:42-69). Web tabs: general, providers, mcp, skills, channels, processes,
storage, audit (W/state.ts:6).

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 10.1 | Each group is one card on bg_surface with inset hairlines (list/group/block/note); headings sit small and muted above | N/screens/settings/mod.rs:465-610 | W/ui/layout.tsx (Section/Rows/SettingRow), every section | DESIGN | M |
| 10.2 | Team section: people with role select, New code, Remove; invites (role → code dialog with address + Copy; Cancel); devices (revoke); "Connect another computer" (signed code). Web has no /api/team or /api/devices UI (teams.tsx is agent teams) | N/screens/settings/team.rs:89-480 | new W/features/team-people.tsx + tab | FEATURE | L |
| 10.3 | Phone section: pairing QR (POST /api/devices/:id/pair, signed), typed code fallback, devices polled every 3 s, the new phone shown in accent, Disconnect | N/screens/settings/phone.rs:87-508 | new W/features/phone.tsx + tab (needs the device key → shell) | FEATURE+SHELL | M |
| 10.4 | Appearance as its own section: language, live steps, dev tools. No theme or accent (dark only; web keeps both) | N/screens/settings/mod.rs:239-326 | W/settings.tsx:230-306 | DESIGN | S |
| 10.5 | Providers: brand tiles (brand colour background, white logo, initial when none); one page per provider | N/screens/settings/providers.rs:339-593, ui/brand.rs | W/providers.tsx, ui/provider-icon.tsx, ui/layout.tsx:103 | DESIGN | S |
| 10.6 | Connectors: one grid of cards. A connected card is taller, shows its state and mode, and has a gear menu (modes ✓, Test, Reconnect, Disconnect). Custom MCP is a card at the end that opens a dialog; there is no separate MCP list. No divider lines | N/screens/settings/connectors.rs:259-570, servers.rs:159-330 | W/features/mcp.tsx:83-286 | DESIGN | M |
| 10.7 | Skills: native-skills switch on top; a page per skill with back; New skill dialog; Keep/Discard/Archive; a file skill shows SKILL.md without front matter | N/screens/settings/skills.rs:140-616 | W/features/skills.tsx | DESIGN | S |
| 10.8 | Processes: mood line, live CPU/memory, a 24h area chart (GET /api/processes/history, 5-min samples) split by part | N/screens/settings/processes.rs:31-523, ui/chart.rs | W/features/processes.tsx:200 | FEATURE | M |
| 10.9 | Storage export/import uses the OS save/open dialogs | N/screens/settings/storage.rs:497-560 | W/storage.tsx:174 + shell bridge | SHELL | S |
| 10.10 | Places: This computer + servers, Open, Forget with confirm, add dialog with code (2.3) | N/screens/settings/places.rs:29-130 | W/features/desktop-servers.tsx:24-71 | SHELL+DESIGN | S |
| 10.11 | Channels and Audit: same content, card style only | N/settings/channels.rs, audit.rs | W/channels.tsx, audit.tsx | DESIGN | S |
| Keep | Memory model (Advanced); Notifications + sound; "Your day"; theme + accent; CLI install/update with versions; Check for updates; own computer / computer apps permissions | W/settings.tsx:62-313, cli-version.tsx, own-computer.tsx | — | — | — |

## 11. Usage and palette

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 11.1 | Metric and range sit as quiet tabs in the strip; the tokens metric shows only with dev tools on | N/screens/usage.rs:149-200 | W/features/usage.tsx:66-97 | DESIGN | S |
| 11.2 | Each subscription's limit windows are rings with reset time; where-it-went is ranked bars; 4 totals | N/screens/usage.rs:445-736 | W/usage.tsx:298-360 | DESIGN | M |
| 11.3 | Palette: 576px float 12% from the top, 48px search row, neutral selection wash, hover selects. Picking a project starts a new chat in it (web opens the overview) | N/screens/palette.rs:97-177 | W/features/palette.tsx, ui/command.tsx | DESIGN | S |
| Keep | Usage agent filter, limit alerts, by-day table, manage; palette searches messages, agents, pages, skills, settings | W/usage.tsx:74,103,351, palette.tsx:48-106 | — | — | — |

## 12. Design-system pieces (cross-cutting, do these first)

| # | Native rule / feature | Native | Web to touch | Class | Size |
|---|---|---|---|---|---|
| 12.1 | Motion catalog: HOVER 150, PRESS 220, SETTLE 200, SLIDE 260, MENU_IN 140, REORDER 320, PAGE 180, ENTER 220, DRAWER 240, plus a global slow-down scale. Pressed controls sink 1px on a spring; colours ease premultiplied, never across tones | N/ui/motion.rs:1-60 | W/ui/motion.tsx, styles.css | DESIGN | M |
| 12.2 | Floating standard: every menu, select, popover and palette is opaque bg-surface, border-strong, card radius, inset 6, enters in 140ms. Rows use the neutral bg-control wash; accent only on ✓. Web floats are see-through with blur + shadow | N/ui/layout.rs:22, ui/menu.rs, ui/select.rs | W/ui/menu.tsx, popover.tsx, select.tsx, styles.css:153 | DESIGN | S |
| 12.3 | Skeletons (line, circle, row, rows, card, tiles, chart) breathing together and still under reduced motion. Never a bare "Checking…" or a centred spinner | N/ui/skeleton.rs:1-80 | new W/ui/skeleton.tsx; every page | DESIGN | M |
| 12.4 | Loader = the Zorel mark turning (no generic spinner). Thinking text = shimmer (web already has it) | N/ui/loader.rs, ui/mark.rs | W/ui/spinner.tsx, logo.tsx | DESIGN | S |
| 12.5 | Faces look toward a near pointer (eyes spring ≤8%) and blink on hover, on arrival, then every 2.6 s | N/ui/face.rs:100-190, app.rs:567 | W/ui/face.tsx | DESIGN | M |
| 12.6 | Segmented with a measured sliding marker + a quiet variant (no track, soft pill) for strip tabs | N/ui/segmented.rs:1-60 | W/ui/segmented.tsx, tabs.tsx | DESIGN | S |
| 12.7 | Overlay drawer: dims the screen, slides from the right on the sheet radius; header (mark, title, Close), titled sections, actions fixed at the foot; click outside closes. Rich settings open here, never inline folds | N/ui/drawer.rs:1-190 | W/ui/motion.tsx:59 (Drawer), agent.tsx, builder.tsx | DESIGN | M |
| 12.8 | Scale: rows 32, compact controls 26, radius control 10 / sm 8 / row 10 / card 16, inset 6; widths PAGE_W 760, PANEL_W 920, MENU_W 288, LIST_W 320, INSPECTOR_W 400; spacing only from the 4px grid | N/ui/layout.rs:10-20, theme/tokens.rs, ui/space.rs | W/styles.css, ui/layout.tsx:45 | DESIGN | S |
| 12.9 | Scene inset (dashed, row-size card for an empty list); the face in a scene sits on a background disc, with normal eyes and no border | N/ui/scene.rs:1-150 | W/ui/face.tsx:108-149, layout.tsx:145,239 | DESIGN | S |
| 12.10 | Charts: `area` and multi-series `lines` with grid, labels, hover guide, tooltip | N/ui/chart.rs:1-80 | W/processes.tsx, usage.tsx:173 | DESIGN | M |

## 13. Shell (what the desktop shell must provide)

| # | Need | Native | Electron today (D/) | Class | Size |
|---|---|---|---|---|---|
| 13.1 | One window across places: switching swaps the root, each connection stays alive, title "Zorel · host", ⌘1…9 / Ctrl+1…9 | N/app.rs:1253-1290, shell/servers.rs:32-70 | one window per server, own partition (servers.ts) | SHELL | L |
| 13.2 | Device pairing by one-time code: P-256 key in the OS keychain (service "Zorel", account = origin); signed session renewed every 50 min; signed approvals and answers; Forget = DELETE device + keychain + servers.json. Web needs a bridge for sign, session header and codes | N/net/link.rs:1-325, settings/places.rs | browser login inside the partition | SHELL | L |
| 13.3 | Glass/blur window + traffic-light position + min size (1.5–1.7) | N/theme/mod.rs, app.rs:1116-1122 | main.ts:155-165 | SHELL | S |
| 13.4 | App menu items Settings ⌘, and New chat ⌘N (1.11) | N/shell/menus.rs | main.ts:379 | SHELL | S |
| 13.5 | Tray on Windows/Linux only (Open, servers, Quit); macOS uses the Dock | N/shell/tray.rs:104-145 | tray on every OS (main.ts:515) | SHELL | S |
| 13.6 | Open a file or attachment in its app; reveal in folder; OS save/open dialogs (storage); system folder picker (local place only) | N/screens/chat/attachments.rs:44, settings/storage.rs:497 | pickFolder exists; save/open and open-attachment missing | SHELL | S |
| 13.7 | OS notifications only inside a bundle with an id; click opens the chat; routine notices too | N/shell/notify.rs:21-80 | HTML Notification + chime (keep) | SHELL | — |
| 13.8 | Single instance, open at login (hidden), keep awake on AC power, dev tools toggle | N/shell/system.rs:157-244, settings/mod.rs:328-374 | single instance/login/awake done; dev tools toggle missing | SHELL | S |
| Keep | Quit dialog with "Don't ask again", auto-update + UpdateCard, notification-settings link, app icons for the apps picker | D/main.ts:227-458, W/quit-dialog.tsx | — | — | — |

## Summary

| Area | Design items | Feature items | Shell items | Size |
|---|---|---|---|---|
| App shell & strip | 7 | 0 | 4 | M |
| Sidebar | 7 | 5 | 0 | L (live reorder) |
| Splash & first run | 5 | 1 | 1 | M |
| Home | 4 | 2 | 0 | S |
| Chat, composer, side panel | 12 | 7 | 1 | L (code editor) |
| Inbox | 3 | 1 | 0 | S |
| Agents, agent page, project | 6 | 3 | 0 | M |
| Memory | 2 | 2 | 0 | S |
| Routines | 6 | 3 | 0 | L (draft editor + canvas) |
| Settings | 7 | 3 | 2 | L (Team + Phone) |
| Usage & palette | 3 | 0 | 0 | S |
| Design system | 10 | 0 | 0 | M |
| Shell | 0 | 0 | 8 | L (places + pairing) |

Suggested order: design system (12) and the strip (1.1–1.4) first, since every page builds on them. Then the
memory/inbox cleanup (6.1, 8.1), which is small and removes behaviour web still shows. Then routines (9.1–9.3), chat
(5.1–5.5), places + pairing (13.1–13.2, 10.2–10.3), and last the canvas (9.4) and code editor (5.13).
