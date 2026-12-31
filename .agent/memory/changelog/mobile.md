2026-11-17 | Browser: take frame on takeover, lease countdown from leaseEndsAt, back/forward and spinner from the server's state; the still-wheel stand-in is gone | the server now sends these; the layout shows them
2026-11-17 | Work › Git: branch switch, a commit's files, conflicts card (status.conflicts) | the server added branches, checkout, commit files and conflicts
2026-11-17 | Git action sheets as one table keyed by the action, not a ternary chain | owner rule: dictionaries over chained conditions
2026-11-17 | pairing.test.ts: serverInfo expectations include fingerprint, and the owner tests that followed now run | the server sends fingerprint since 17d94ec; the stale expectation stopped the owner setup
2026-11-17 | Browser: "Ver como celular" in the control's More sheet (viewport frame) | the person sees the page at a phone's size; the agent keeps the computer's
2026-11-17 | Files reader shows pictures (zoomable, pictureSource); terminal screen lists the chat's commands (listRuns) | the server's raw-file and runs routes
2026-11-17 | live edit steps show the line (liveTitle) | the server now sends WorkStep.line for ACP and Claude edits
2026-11-17 | Work prompts to the agent (askResolveGit, askResolveUndo, conflicts card) are English literals now | owner rule: prompts in English; the old ones went through t()
2026-11-17 | refactor, no behaviour change: branch switch and a commit's files as their own sheet components (state out of GitPane); the refusal's duplicate conflict button removed; BrowserState derived from the contract; picture types from contracts files | review findings (ponytail + thermo-nuclear)
2026-11-17 | type check with `bun check -p apps/mobile/tsconfig.json` instead of tsc | owner's choice
2026-11-18 | production build in CI: apps/mobile/eas.json, .github/workflows/mobile.yml (EAS for Android and iOS; the Android APK to R2 under mobile/<version>/ with releases.mobile.json), scripts/mobile-release.ts (tested) | the owner wants the app built in CI and hosted on R2, as the desktop's update feed is
2026-11-25 | one count = approvals + questions + Sua vez (memories no longer counted); floating menu replaced by the Zorel menu page | spec 030 D9, D14
2026-11-25 | pairing ends with a Suggestions step | spec 030 opt-in for suggestions
2026-11-25 | Agenda screens (list + meeting page) and push token registration after pairing added | spec 031 T120, spec 030 T070 phone side
2026-11-25 | approvals count only mine (splitMine), Sheet leading action, push re-registers on start and token change | spec 030 D5/D6/D9, SC-002, D15
2026-11-25 | mobile structural refactor: TasksProvider split, link.team via typed TeamApi (team.ts gone), useLoad/useRoutines, useWhoDecides, waitingItems, pushBlocker + push sent once per device/token, meeting page from list cache, createChat options, listOpen/ClosedTasks, suggestions group | contracts changed and review cleanup
2026-11-25 | relay devices route all HTTP and sockets through the sealed channel; session = relay hello + placeholder bearer; forget-after-3 skips relay devices | phone paired via LAN relay failed session (plain POST to /s/<id>/api/...) and got forgotten
2026-11-25 | new task page, Iniciar on planned tasks, menu row Nova tarefa | spec 030 US10 / T082
2026-11-25 | tour.tsx replaced by tips.ts (registry + placement math) and coachmark.tsx (useTips, Coachmark, ExampleChips); examples are Chips | owner: tips unrefined, ring was an off-screen ellipse, examples wrong format
2026-11-25 | Tarefas Hoje suggestions: kind icon, expiry line, hidden when expired, reload on "tasks" change; pairing suggestions copy calendar-based | spec 033 event-driven suggestions
2026-11-25 | Novo canal: Agentes checked list, default last used, may be empty | owner: suggest agents, allow none
2026-11-25 | no-agent chat: Empty + Adicionar agente replaces the Composer (nobodyAnswers) | owner request
2026-11-25 | Attachments shown as pictures (thumbnail + full-screen viewer) in the phone chat; the nav brand button padding made symmetric | the phone showed only file names; the viewer follows the desktop
2026-11-25 | Logo drawn with react-native-svg (same paths as the desktop SVG); menu button circle when alone; Home recent rows 2 → 5, empty channel line | per the Tech Leader's review: views drew tapered arcs; designer spec
2026-11-25 | Projects on the phone: Home section (3), /projects, /project/[id] with new channel and box, Menu › Lugares entry | the phone had no project screen; designer spec §1–5
2026-11-26 | turn trace chip/sheet/detail, pass line and ContinueCard replace the reply fold and the limit note line | spec 035 phase 3
2026-11-26 | trace rows/why from the server; noteItem dispatcher; rounds indexed once; formatStepDuration | code-quality review
2026-12-06 | removed the New agent entry (Zorel builder chat), the needsYou filter and the Zorel special cases; i18n mobile.agents.new/newHint/newPrompt dropped | spec 042: the built-in Zorel agent no longer exists, mobile gets no create flow
2026-12-29 | Tasks: a command left running puts its task under Waiting, the row says what it waits for | spec 063: it read as Queued on the phone
2026-12-30 | new look: tokens primary/onPrimary/past/now/next in native-tokens, ink buttons and switches, raised bubble, coral cursor, model picker folds older models (`byAge`) and shows the limits line | follow the web's new design; not seen on a device yet
2026-12-31 | a project's folder shows its colour | same data as the web
2026-12-31 | an html artifact runs its scripts in the web view, no network; a link asks with its address | same rule as the web
2026-12-31 | browser: Drag from here in the long-press sheet | a plain drag scrolls
