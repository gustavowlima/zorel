2026-11-02 | added agents, chats, messages, memories (FTS5), CLI/API engines, layered context, consolidation | MVP
2026-11-02 | channels (chat_members, @mention, handoff up to 3), skills (memories.kind), MCP (hub + gateway + approval), keys in the keychain (Bun.secrets), own FTS index with title | request "implement everything"
2026-11-03 | LocalOnly guard (Host\/Origin), forgotten ones in consolidation + pending cap, restore memory | best-practices audit of the references
2026-11-03 | D5 revised: API key becomes a harness credential (Claude SDK, Codex, OpenCode ACP); effect/ai internal only | own loop over effect/ai is weak compared to harnesses like OpenCode
2026-11-03 | API key from any provider (including Anthropic/OpenAI) → OpenCode; subscription → owner's harness | a single path for keys, same behavior across models
2026-11-03 | automatic account\/model failover becomes supported, optional and with a terms notice (phase 2b) | user request; before it was manual switching only
2026-11-03 | database: direct bun:sqlite → Drizzle 1.0 rc over @effect/sql (phase 1) | native Effect 4 integration, SQLite→Postgres portability, generated migrations
2026-11-03 | local driver: @effect/sql-sqlite-bun → @effect/sql-libsql; RAG enters the design (D18) | native vectors without extension; user request
2026-11-03 | memories+skills → learned knowledge pages; upload RAG and libSQL removed; driver back to sqlite-bun | request: light, simple, efficient; knowledge base = learning
2026-11-03 | shadcn headless base: React Aria (--base aria), not Radix nor Base UI | user decision; built-in a11y and i18n
2026-11-03 | turn event contract (events.ts) and subscribeStatus | engine first; prototype becomes the event spec
2026-11-03 | database migrated to Drizzle (effect-sqlite-bun), repository in Effect, adoption of the MVP database with backup | D9, phase 1
2026-11-03 | turn runtime (queue in the database, WebSocket RPC, recovery on boot); SSE removed | phase 1, ARCHITECTURE §5
2026-11-03 | phase 1 close: masked logs + spans, Actor and owner/audience on memories, first token, errors as code, daily backup keeping 7 | ARCHITECTURE §12, §13
2026-11-03 | comments now in English | user request
2026-11-03 | native Claude session (Agent SDK) with per-session marker | phase 2, step 1
2026-11-03 | native Codex session (minimal client, isolated CODEX_HOME); D16 revised | phase 2, step 2
2026-11-03 | multi-account: provider_accounts, account per chat/agent, login/status via CLI | phase 2, step 4
2026-11-03 | real steering in Codex, reasoning level, cache tokens per turn | phase 2, step 5
2026-11-03 | attachments and images; session per provider (returning to Claude sends only the delta); phase 2 completed | §12, §13
2026-11-03 | GET /api/usage and RPC approvals | Usage and Needs you screens
2026-11-03 | failover per agent/chat, wait for limit, usage reading per account | phase 2b
2026-11-03 | workspace with shadow git, per-agent access, native tools, diff/undo, turn watchdog | phase 3
2026-11-03 | consumption (cost, limit windows) and real model names from the CLIs | phase 2c
2026-11-03 | position on projects and chats + reorder endpoints | drag and drop in the sidebar
2026-11-03 | audit log with evlog writing to SQLite | user request
2026-11-03 | context endpoint, window in the catalog, $skill in the turn | new composer
2026-11-03 | claude-cli loads user/project/local settings with policy-only permissions and no hooks; CLI slash commands listed and dispatched | run Claude Code's own / commands
2026-11-03 | run panel: project scripts in terminal tabs, local servers with open in browser and stop | phase 3c
2026-11-03 | git in chat: status, commit with model-drafted message, push, PR via gh, new branch; audited | git workflow without leaving the chat
2026-11-03 | worktree per chat (POST/DELETE /api/chats/:id/worktree) | isolate parallel chats
2026-11-03 | agents create/edit agents via tools with approval card; access limited to the proposer's | phase 4
2026-11-03 | agent versions with restore; export/import profile without account | phase 4
2026-11-03 | human-evidence rule, confirm and zero_search_memories | more reliable memory
2026-11-03 | protection against loops and repeated failures in the turn | stop runaway turns
2026-11-03 | routines: cron, run now, local webhook, tool zero_routines | phase 7
2026-11-03 | Builder (Build with AI) and creating a whole team in one card | user request: one assistant to create several agents at once
2026-11-03 | pause everything and system notifications | item 1 of the list
2026-11-03 | resume automatically on limit reset | item 2 of the list
2026-11-03 | edit from here (rewind) with optional file undo | item 4
2026-11-03 | phase 4 closed: default agent per project and connector catalog | item 5
2026-11-03 | browser: hover, select, scroll, upload, dialogs and browser_run | item 6
2026-11-03 | knowledge pages with versions and agent tools | item 7, phase 3b
2026-11-03 | ACP: OpenCode and Gemini CLI through one adapter | item 8, phase 5
2026-11-04 | ACP agents confined in the macOS sandbox below full access | before, Workspace level allowed everything
2026-11-04 | per-agent permissions (web, browser, connectors, always allow, request access) | user request: per-agent control of what it may reach
2026-11-04 | skills: read on demand, propose improvement with diff, versions and restore | skills improve with review and can be rolled back
2026-11-04 | selectable computer skills and option to use Claude Code/Codex native skills | user request
2026-11-04 | OAuth connectors (oauth.ts, mcp_servers.auth, sign-in/callback routes) | user asked for a one-click connectors section
2026-11-04 | Hub.refused + env in MCP server patch | reconnect a connector with a refused credential
2026-11-04 | renamed Zero → Zorel (env, keychain, tools, data folder with legacy) | user chose the name Zorel (owner of zorel.dev)
2026-11-04 | zorel_start_task (delegation with return to the originating chat) | team phase: agents become a team
2026-11-04 | prompts, tool results and errors in English; no language instruction | user request: everything in English without forcing a language
2026-11-04 | cross-platform procs.ts + real-time consumption in Processes | user asked for live consumption; everything must run on Windows, macOS and Linux
2026-11-04 | terminal on Windows (PowerShell) and ACP sandbox on Linux (bubblewrap) | rule: everything on all three OSes
2026-11-04 | zorel_ask_user (question with options, answer goes back to the agent) | team: agent asks instead of guessing
2026-11-04 | export/import workspace (phase 7) | move to another computer without losing projects, agents, chats and knowledge
2026-11-04 | closing of the mention handoff, follow-up without mention stays with the colleague, Status/Result/Evidence format, notice at the limit | real team test
2026-11-04 | cheap router for messages without mention; MCP gateway in SSE with ping | user asked for the router; question expired at 5 min
2026-11-04 | fs-ops.ts + POST /api/chats/:id/fs; cross-platform openFile | interactive Files tab; openFile only worked on macOS
2026-11-04 | GitStatus.files: string[] -> {path,status}[] | Git panel shows A/M/D/R per file
2026-11-04 | API requires the session secret; Claude Code sandbox; whole cards; gitdir validated; inert import; attachments without inline HTML; browser only http(s); Windows without cmd | security audit (cloudflare security-audit-skill) confirmed the findings
2026-11-04 | browser: launch over pipe, context per agent, logins sealed in the keychain, Chromium bundled in desktop, sign-in window | app independent of Chrome and with no CDP port
2026-11-04 | memory: owner, essentials, rotation per scope, keywords, corrections, grounding, secretlint, Schema in parse | evaluation showed 1/25 with other words, 2 false memories, correction without effect, latent leak between owners
2026-11-05 | steer: Claude gets real steering (steerGate by uuid, no timer); "Send now" interrupts when the engine can't steer; MENTION_RE moved to contracts, e-mails no longer call agents | one mention rule for server and web; no stray result leaks into the next turn
2026-11-05 | steerGate: orphans, 30 s protection limit, steer only after stamping is seen | Stop returns at once and nothing of a pending steer leaks; a CLI that ignores uuids can't freeze a turn
2026-11-05 | claude sandbox split in policy tier + flag layer; agent env without app ZOREL_*; macOS shell zsh; chats.access + effectiveAccess + audit | SDK dropped allowLocalBinding/autoAllowBash from managedSettings; per-chat access was asked by the user
2026-11-05 | chat access only narrows; Stop closes the Claude session when a steer is pending; send-now fallback saves the message after the interrupted turn | review of the agents' changes: elevation path, unseen work after Stop, out-of-order history
2026-11-05 | agents working at once: global configurable limit, chats over it wait in line | user asked for a limit set in Settings
2026-11-05 | zorel_preview: any project's dev server on a free port, shown in the chat's Browser panel | user wants previews for any project, without containers or portless
2026-11-05 | per-agent monthly and per-reply token limits, archive, retry | user asked for items 1-3 of the comparison list
2026-11-05 | routines triggered by connector events (poll a read-only MCP tool, run on new items) | item 4 of the comparison list
2026-11-05 | Run button: the person starts the project server like zorel_preview | user: "rodar localmente" = Zorel runs the project in the chat folder
2026-11-05 | task chats inherit the asking chat's access level | the chat's level must cover every agent working for it
2026-11-05 | chat access level overrides agents both ways, including Full access | user chose option B
2026-11-05 | runs endpoint; steps keep reads/searches and 4000 chars of output | user wants each agent session reviewable after it ends
2026-11-05 | steps got `detail` next to a short `title` (describeTool for Claude, commandStep for Codex/ACP); migration step_detail | the live steps list showed whole commands; show a summary and the command dimmed
2026-11-05 | Step (saved on the message) got optional title and detail, filled for native steps | a finished reply should show the summary and the command like the live list; optional so old messages and MCP steps still decode
2026-11-05 | runawayGuard ignores successful edits; saved steps got `ms` plus `thought`/`reply` timing steps (replyTiming, EngineEvent thinking) | four successful edits to one file stopped a real turn as a loop; the finished list should show where the time went
2026-11-05 | review fixes: refused edits count in runawayGuard; Replied times only writing; WebFetch detail without query; commandStep reads Windows paths and powershell/cmd wrappers; shared relTo in claude-sdk | reviewer findings (a refused edit looped past the guard, tool time inflated Replied, signed URLs saved, Windows titles wrong)
2026-11-05 | nextQueued puts depth-0 turns first; steer only joins the running agent's own reply, holds the worker while it queues, returns {joined} | a message sent with Send now waited 201 s behind three chained turns, and a steer for another agent went into the wrong reply
2026-11-05 | Agent.memory/knowledge, Memory.agents + fileSkills agents, learningOf gating in consolidate, withheldTools, `remembered` event, migration agent_memory_skill_agents | per-agent learning, knowledge access and skills
2026-11-05 | memory phase 1: cheapModel (Provider.cheap) for router and consolidation with fallback to the chat model; consolidate(how: window/all/quiet) + chats.learned_until + learnWhenQuiet (10 min idle, QUIET_MIN 3, cancelled by a new worker); learned messages never evidence again; consolidation prompt gets pinned() memories only; ftsQuery with stopwords; textTaken → 409 on memory edit/restore; removeProject/removeAgent delete pages; ChatStatus.waits | short chats never learned, memory ran on the chat's (expensive) model, prompt grew with every memory, noisy search, 500 on edit collisions, orphan pages
2026-11-05 | efficiency: native sessions keyed on turn.frame (no memories) + memoryNote for changes, SESSION_IDLE_MS 55 min, SESSION_MAX_CONTEXT 60k input tokens, MEMORY_NOTE_MAX 2k; skill steps only for $handle; idleTools hides read tools with nothing to read; history by HISTORY_CHARS 80k (withinBudget) and window consolidation by chars (KEEP_CHARS 40k); consolidation reads reviewed() memories (relevance first) and messages cut at 4k; readPage by section (24k cap), search names the section, pageIn/hasPages | memory changes reopened sessions and resent ~50 messages; skill bodies and idle tool schemas cost tokens every turn; one huge message rode along forever
2026-11-05 | pages as Markdown files: page-files.ts (format, parse with Bun.YAML, atomic write), Store.layer(path, pagesDir) writes through savePage/pinPage/removePage/removeProject/removeAgent under a semaphore, syncPages(deleted) imports outside edits/new/moved files, PageSync layer (start + fs.watch 300 ms), pages.file/hash (migration page_files), transfer moves knowledge/ to the backup on import | the user wants pages as .md (Obsidian/VS Code/git), SQLite stays the index
2026-11-05 | Agent.knowledge write/read/none (migration agent_knowledge_write keeps writers writing; new agents "write"); withheldTools: write needs "write", propose_skill needs memory != read; an agent's change to an existing page asks the person | pages access separated from the memory mode, and agents don't overwrite pages unseen
2026-11-05 | zorel_remember (REMEMBER_TOOL; withheld in memory "read"), memories.agent_id (migration memory_agent), consolidation credits agent notes to the agent that replied after the evidence (parseConsolidation returns evidence) | agents keep facts during the reply; agent notes no longer always land on the lead
2026-11-05 | Preferences.memoryApproval (review | undo, PUT /api/preferences/memory-approval, migration memory_approval) replaces per-agent auto/ask; learningOf returns learn | read; consolidation and zorel_remember read the preference | three modes per agent were too much for one decision (the brain doesn't remove the need for review)
2026-11-05 | memory map A1: entities/memory_entities/relations/entity_links + entity_index (FTS5 trigram, custom migration), consolidation and MAP_SYSTEM backfill return entities/relations (mappedOf), linkMemory with findEntity (exact/alias → trigram words → sameName), zorel_remember topics, hand-written facts hang off ownerPoint, GET /api/memories/map | the memory as a brain (an Obsidian-like map), stage A1 of A1–A4
2026-11-05 | memory map A2: recall() in prepare = association (namedPoints seeds → spread PPR → factsAbout scored) + FTS, deduped, 2k chars | facts reachable through the map but not by their words weren't recalled (paraphrase recall 0/25 stays for A4 embeddings)
2026-11-05 | Preferences.memoryModel (PUT /api/preferences/memory-model), memoryModelFor: chosen → env → cheapModel; Settings › General › Memory section | a memory model picker in settings; choosing beats only the automatic
2026-11-05 | Preferences.routerModel (PUT /api/preferences/router-model), routerModel(chatModel, chosen) | the routing model gets the same picker as the memory model
2026-11-05 | memory map A4.1: entity aliases + category (IS_A relation) in extraction and backfill, namedPoints tolerates plurals, bench asks in other words via recall (and fixed the bench's old consolidate(chat, true) call) | paraphrase recall without embeddings: real Haiku run words 3/5 → recall 4/5
2026-11-05 | memory map A4.2: bridges (entity_links) connect/disconnect endpoints, map includes far ends + bridge links, recall spreads across but takes only the far point's own facts; removeProject deletes the scope's entities | manual cross-project links, never automatic; a removed project left an orphan point
2026-11-05 | memory map A4.3: Store.sleepMap (orphans out, twins merge: facts/relations/bridges/aliases/weight), twins(), daily fork in runtime | a later alias can make two points one thing; points of deleted facts lingered. No decay/contradiction flags: false positives > value
2026-11-08 | recall bench files needles (frozen real map) and noise on the map, reports reach by map/words/pin, --check PARA_FLOOR 6 | spec 001 US1: map recall was never measured; paraphrase reach without pin 6/25
2026-11-08 | MCP and browser results over 16k chars reach the agent as 3k + handle; zorel_read_result reads the rest; snapshot 30k cut removed; display marker in English | spec 001 US3: MCP results reached the agent whole and were resent every step
2026-11-08 | sessionless engines: system = stable, dynamic as <context> after the new message (sessionless()) | spec 001 US4: per-turn recall in the system prompt broke the provider cache
2026-11-08 | addMemory merges by canonical(text) within scope+owner (active facts) | spec 001 US2: dedupe 5/11 → 8/11, reversed meaning kept
2026-11-08 | consolidation drops a fact that restates a skill of the same answer; prompt rule added | spec 001 US6: procedure was kept as skill + 2 facts
2026-11-08 | linksAmong pairs co-mentions in JS, single IN for relations | prepare p50 19.7 → 4.3 ms at 1k mapped memories
2026-11-08 | recalled section opens with UNTRUSTED_NOTICE; noClose() on everything inside <context> | spec 002 US3: recalled text could close the block and read as instructions
2026-11-08 | message_index FTS5 + recall fuses map, fact FTS and past-message excerpts by RRF k=60 (10 per source, 5 excerpts shown) | spec 002 US1/US2: conversations were never recalled; LongMemEval-S 0 → 0.940 hit@5
2026-11-08 | pinned pages carry their text (2,000 chars); page writes refused unless read and unchanged since; empty search says not to guess | ideas from Mastra Knowledge: a standing rule cost a tool call; blind whole-page overwrites
2026-11-08 | map extraction and consolidation ask for everyday-word aliases and a plain category | paraphrase reach without pin 6/25 → 15/25 (Haiku filled aliases for 1/25 needles)
2026-11-08 | recall adds a meaning source (local all-MiniLM-L6-v2, in-memory vectors) fused by RRF | spec 003: paraphrase reach without pin 15/25 → 25/25
2026-11-08 | pins halve to 4,000 chars once the local model is ready (pinBudget) | spec 001 SC-005 unblocked by spec 003: memory layer ~2,190 → ~1,325 tokens/turn, reach 25/25
2026-11-08 | outside-text rule in instructions; MCP/browser results with instruction-like text get a warning line (guarded) | spec 004: tool results could steer the agent unmarked
2026-11-08 | MCP tools deferred behind zorel_find_tools/zorel_use_tool past 10k chars of definitions | spec 005: every MCP tool cost tokens in every request
2026-11-08 | Telegram channel: paired accounts talk to Zorel through the runtime | spec 007: first external channel
2026-11-08 | tool classification skips a namespace prefix shared by all of a server's tools; snapshot/screenshot/status/version/wait/is read only alone | agent-desktop: every tool is desktop_*, all would have needed approval
2026-11-08 | computer apps: in-app agent-desktop install (checksum), per-agent apps read/use, 7 tools, approvals on commits | spec 008 replaces the npx connector (needed Node, 67 tools, whole computer)
2026-11-05 | twins() no longer merges close spellings (Dice); the daily sleepMap catches each run's failure | "react"/"preact" and "python 2"/"python 3" merged, with no undo; a database error ended the daily repeat until a restart (Effect.ignore lets a defect through)
2026-11-05 | the worker ends a chat "failed" (not idle) when its last turn failed (store.turnRow); zorel_list_agents counts only running/waiting as working | the sidebar never showed a failed chat: the status always went back to idle
2026-11-06 | Step.at (text length when a step began); the batch's text is flushed before a native step; gateway tools wait (≤400 ms, settled()) for words written before the call | the chat lays replies out text, steps, text… as they happened; a step in a batch used to land before words written first
2026-11-09 | agents' own Linux computer (Podman first, Docker fallback), 5 computer_* tools, project folder lent | spec 009: Zorel had no isolated computer
2026-11-09 | Processes: servers only from a chat's own shells/sessions; preview test no longer leaks a server per run | the screen listed every listener in the repo folder; 68 orphaned test servers had piled up
2026-11-09 | browser acts/pointer, risky by page names, own tabs only; ACP risky asks; container remount + .git ro; desktop risky words/keys | functional review
2026-11-09 | Antigravity engine via agy acp with Zorel-owned gemini dir (request-review) | user asked; agy honored the person's always-proceed
2026-11-09 | stdin session secret, pinned agent-desktop, container hardening, per-chat screencast, local-network asks, browser full screen | review follow-ups
2026-11-10 | in-app install for agy and OpenCode (official source, checksum); which() replaces Bun.which | user asked for Install; Bun.which ignored runtime PATH changes
2026-11-10 | agent teams: tables, /api/teams, handle clash rule, @team routes via route_team_id | spec 010 (user asked for teams with routing)
2026-11-10 | outside cap (webhook/watch turns at ask, facts to review), quietly() for background learning, setAsideRoutes persisted, release() on chat delete | spec 011, architecture review
2026-11-10 | routine runs: outcome marker, delta, queue (20), look first, delivery channels, time profile, day start, Today, week, history + retention | spec 012
2026-11-10 | spec 013 P1-a: routine flows (versions, executor with step rows, resume, no double writes, approvals per run step, tool catalog/options/test step); Hub.call uses tools/call directly | the SDK callTool throws InvalidParams after running, which would make a write look never-sent
2026-11-10 | spec 013 P2: once/monthly/message triggers, watch interval, trigger Test now, delivery to a connector as run steps, gone connector blocks turning on | the rest of spec 013
2026-11-10 | spec 013 gaps: Telegram cards for routine approvals, several channels + filter + run per message, dedupe within a read, delivery dry test, outputSchema in the catalog | review against the spec found them missing
2026-11-11 | granted access starts the agent's next turn by itself | user had to send ok after granting the browser
2026-11-11 | spec 015: server refuses agentless chats/sends and removing the last agent; Telegram answers as an agent | user decision
2026-11-11 | new connectors read-only by default; read-mode servers cap grants; installed apps endpoint | user decision
2026-11-11 | own computer: host option, lent folders, live state, start/restart/open; Podman always when installed; app icons | user request
2026-11-11 | spec 014 M1: server mode, Better Auth, vault, guard, setup and sign-in | user decision
2026-11-11 | spec 014 M2-M7: team, visibility via refOf + SC-004 route matrix, devices, browser lease/masking, PTY engine sign-in, Dockerfile | user request
2026-11-11 | cli/ module: install Claude Code and Codex, versions and updates with rollback | user request
2026-11-11 | Builder: no redirect to existing general agents; decline asks what to change | user: the Builder is the agent creator
2026-11-11 | approvals: decision carries reason + overrides; builder creates with overrides | quality review blocker
2026-11-11 | Antigravity: several accounts, each folder its own --gemini-dir with a file login | user request; keychain allows one login per computer
2026-11-11 | Antigravity limits via `agy -p /usage`; account folder holds .gemini | user request: show Antigravity limits
2026-11-11 | approvals carry agent proposals as data | review: no text round trip; localized titles
2026-11-11 | spec 016: agents called together run at once; per-agent worktrees for a second writer | user request
2026-11-11 | spec 017 P2: approved SSH commands for the Installer | user request
2026-11-11 | spec 017 P3: Installer agent and docs recipes | user request
2026-11-11 | CI publishes the server image to GHCR; the Installer pulls it | spec 017 follow-up
2026-11-13 | server setup wizard: curl zorel.dev/server | sh → zorel-server setup (clack), direct systemd or Docker, Cloudflare Tunnel recommended | intuitive install without exposing the machine IP
2026-11-13 | add project from a git repository (clone) or a folder | user request; server clones https-only to public hosts
2026-11-13 | remembered chat event also announces proposed (pending) memories, not only ones kept on their own | clients show suggestions where they were learned
2026-11-13 | PUT /api/chats/:id/file (writeFile): the Files editor saves an existing file inside the chat folder, ≤1 MB | native editor
2026-11-13 | ponytail audit cuts applied (see server.md) | user ran /ponytail-audit and approved
2026-11-13 | pairing by one-time code: zorel-server pair + the app's code field, confirmed codes in the DB | user asked to drop the browser from desktop sign-in safely
2026-11-14 | code-only sign-in: no passwords/e-mails/passkeys/2FA/step-up/setup link/web app in server mode; invites and lost-device codes are pairing codes; device-signed codes for another computer; zorel-server pair makes the first owner | user: "no browser needed", connect without e-mail and password
2026-11-14 | RPC `changes` stream: which list changed through the API | other people/devices' changes never reached open apps
2026-11-15 | notices and subscribeStatus filtered per item by viewer (sees) | notices leaked to every team member; new chats had no status
2026-11-15 | routines can run in their own chat, a picked chat or a new chat per run (run_in, run_chat_id, routine_runs.chat_id) | owner asked for the output to be the agent, an existing chat or a new chat
2026-11-16 | learning kept at once with Undo; no review queue; outside text never evidence; resume quiet learning at start | owner: memories shouldn't go to Needs you
2026-11-17 | web route, GET /api/login and its cookie, ZOREL_WEB_DIR and the web build removed; Preferences.memoryApproval and its PUT removed from the contract; Linux bundle helpers moved to apps/server/scripts | FR-010 and FR-001: the engine serves no UI; memoryApproval had no consumer
2026-11-17 | per-chat failover removed (Chat/ChatPatch.failover, chats.failover column); default backup list in Preferences.failover + PUT /api/preferences/failover; resolution agent list → default → none | owner: backups live per agent and globally in Settings only
2026-11-17 | zorel-server pair prints the invite link first; /api/server says the identity key's fingerprint | owner: one thing to paste, desktop verifies fp before spending the code
2026-11-17 | workspace copy bundle: GET/POST /api/workspace/bundle (bundle.ts, WorkspaceBundle v1), inert import in one transaction, owner-only import | spec 023 stage 1 (engine)
2026-11-17 | Agent.color (named hue key or #rrggbb) in contract, db column, create/patch, bundle | owner: agents get a chosen colour
2026-11-17 | Builder → visible built-in teammate Zorel (builtin zorel, always present, model/account/effort only, @zorel, ZOREL_TOOLS + zorel_guide, persistent direct chat) | owner decision
2026-11-17 | Chat access level removed: effectiveAccess(agent) only; task chats start at null; desktop AccessChip removed (chat/access.rs deleted) | owner: a chat level could widen an agent the owner narrowed; permission belongs to the agent
2026-11-17 | find in files: GET /api/chats/:id/find (find.ts, JS RegExp over the tree's file list, caps 2000/200, one JSON response) | owner: project-wide search; TS walk instead of ripgrep to avoid shipping a binary per platform
2026-11-17 | browser: take frame, leaseEndsAt in state, canGoBack/canGoForward/loading per tab | the phone needs the lease's end and the navigation state the layout shows
2026-11-17 | git: GitStatus.conflicts, branches, checkout (decide), commit files | the phone's Work › Git needs them; the desktop's status helper sends conflicts: []
2026-11-17 | browser: viewport frame (phone size only for the holder, back on release), state.viewport; previews at the page's own size | the person needs to see the phone's layout without moving the agent off its coordinates
2026-11-17 | chats: GET runs (commands, oldest first), GET file/raw (raster pictures only, 415 otherwise) | the phone's terminal lists commands, the Files reader shows pictures
2026-11-17 | WorkStep gains line (steps.line, migration step_line): ACP locations and Claude's Edit; Codex none | the phone shows where an edit starts; Codex's diff text is not verified to carry lines
2026-11-17 | refactor, no behaviour change: agent browser tools to browser-tools.ts (browser.ts 1062 → 771 lines); AttachmentFile and RawFile to file-routes.ts; chatFolder in workspace.ts; WorkStep to work-step.ts with primitives.ts; RPC runs removed (no client, the HTTP route serves the phone); viewport on the lease (holder.phone) with takeViewport/releaseViewport | review: browser.ts crossed 1k in this branch, the route folder logic was duplicated in main.ts and RawFile, and the viewport flag lived in two places
2026-11-17 | WorkStep and Id/Millis back in contracts index.ts (work-step.ts and primitives.ts deleted); ten unused contract type aliases removed (AgentVersion, RoutineRun, RunStep, CatalogTool, RoutineWeek, SearchHit, ContextUsage, ProcessList, AgentRun, UsageRow); wire.json unchanged | review: the two files had no caller outside contracts and events.ts already imported from index.ts; the aliases had no reader
2026-11-22 | chats gain modelPinned (chats.model_pinned, default false): automatic = each agent answers with its own model, account and effort; pinned = the chat's; PATCH with model/accountId/effort pins, modelPinned: false unpins | the owner wants the model picked for the whole chat or left to each agent ("Automático"), not the lead-only rule of 17/11
2026-11-22 | PATCH: effort alone no longer pins (pinnedAfter looks only at model/accountId); modelPinned: false gives the chat its leader's model and accountId back (main.ts update), so the chat's own work uses the lead's again | a chat pinned by an effort change swapped every agent's model without a model pick; the chat's own work kept the old pick after going automatic
2026-11-22 | zorel_request_access asks for full access (agent.access) or sites (AgentPermissions.hosts, optional, ≤50, canonical lower-case) the sandbox lets the shell reach; sites go in the SDK's policy tier per session; sandboxBlock reads the sandbox's refusals and a PostToolUse note + ACCESS_BLOCK_RULE tell the agent the cause is its access level | the person sees why a command is blocked and grants the exact access on a card
2026-11-23 | tasks table + API (GET/PATCH /api/tasks), hand-off creates a task, Status line sets outcome, zorel_task tool (create/update/close, own chat only) | spec 027 phase 1 and 4; live state derived by clients
2026-11-23 | access card title as catalog key; approval applies only the change the card showed; .lan and .home.arpa count as local network; PostToolUseFailure sandbox notice; copy reclaimed before the next turn of its agent starts; deleting an agent cleans projects' agentIds | review items R6, R8, A1, B6, B7 and access texts
2026-11-25 | spec 030: shared channels, per-person OAuth, worktree summary, suggestions table + routine + zorel_suggest + /api/suggestions | channels/tasks redesign
2026-11-25 | spec 031 agenda endpoints (calendar connector read/write, routine items); spec 030 T070 push token + Expo push for Precisa de você / Sua vez | agenda phase 1, push phase 8
2026-11-25 | PUT /api/chats/:id/people: a non-owner member may send the list minus only themself (leave); /api/terminals?agent= opens a shell in that agent's worktree | spec 030 Sair do canal, Abrir no Terminal
2026-11-25 | spec 030/031 structure: suggestions.ts + agenda-routes.ts groups, channelPolicy, accountOwner, hub.as + per-person client map, personId required, suggestions routine by id (preference), createChat with people, notifyPerson, contract checks for agenda/meetings, suggestions.routine_id dropped | review refactor, behavior unchanged
2026-11-25 | suggestions routine chat: Zorel gets the owner's read connector tools + zorel_suggest (zorelExtra in suggestions.ts) | the routine could never suggest anything
2026-11-25 | tasks by hand: POST /api/tasks and /api/tasks/:id/start (spec 030 US10) | owner-approved feature
2026-11-25 | pairing codes carry a device name; claims dedupe by installationId | re-pairs piled up duplicate devices
2026-11-25 | spec 032: Google Calendar through Zorel's own Google OAuth (connect/callback/disconnect, preferred agenda source) | owner decision: no Composio/MCP for the agenda
2026-11-25 | spec 032: the Google OAuth client is pasted in the app (secrets google-client), env only a dev fallback | owner: no .env, each person/admin brings their own client
2026-11-25 | suggestions event-driven: signals log + detectors + SuggestionRunner; routine and zorel_suggest removed (spec 033) | owner decision: no AI scanning, AI only on Iniciar
2026-11-25 | chats.create accepts agentIds [] (send still refused with ChatNeedsAgent) | owner: a channel may be created with no agent
2026-11-25 | an agent's copy (worktree) is its turn's folder with a "Your copy" note in its context; clients hide the copy card while the agent works (workingAgents) | owner: the question comes when the work is done, not mid-turn, and the agent must know it is in a copy
2026-11-25 | a hand-off by mention creates a task (taskChatId null) and closes it when the teammate answers; a stopped or failed turn leaves it open | owner: Tarefas was empty while agents handed work by @mention

2026-11-26 | chain stops by repeat, stall or budget (MAX_STALL 3, MAX_CHAIN_TURNS 30) instead of the depth limit 3; a limit handoff carries its reason | owner: the depth limit stopped good work at its third reply and let ping-pong through without a reason
2026-11-26 | chain: a round counts once for stall; a round start is not progress; a done-closed mention task repeats as a repeat; outside text does not reset the budget | owner: three partial answers in one round stopped the chain; ping-pong of same work ran to the budget
2026-11-26 | copies: automatic only when the folder is busy with another writing agent (kept as is); the copy card hidden while its owner works | owner chose it over single-writer and copy-on-request
2026-11-26 | work goes only to agents in the chat: start_task and zorel_task refuse outsiders; zorel_list_agents marks inChat | owner: a chat with only the lead handed work to agents outside it, seen only in Tarefas
2026-11-26 | start_task and zorel_task accept the caller itself: its long work runs in its own task chat, no card at the turn's level; a task chat can't hand itself more | owner: agents may create a task for themselves (as agentes-chat does)
2026-11-26 | send now never interrupts: joins the reply if the engine takes it, else queues as the recipient's next turn ahead of depth>0 hand-offs; holding Deferred removed | owner: the app waited on the running chain; Stop is the only interrupt
2026-11-26 | Stop with no turn named keeps your queued messages (depth 0) and drops only queued hand-offs (depth > 0) | owner: Stop must not delete a message already sent
2026-11-26 | hand-off chain state moved from memory to the database (chats chain_*, turns round_*); router forked off the worker loop; start_task dedupe; mention cap announced | restart lost wrap-ups and reset the budget; parallel askers overwrote each other's round; a 20 s router call blocked the chat's queue
2026-11-26 | teammate labels + rule, zorel_pass, cheap models for codex/openai; thanks word-list rejected | spec 035 phase 1; owner chose no fragile filter
2026-11-26 | router sees each agent's reach; route_note stored; start_task flake fixed in the test fake | spec 035 FR-1.4
2026-11-26 | same/time chain brakes; limit handoff carries held agents | spec 035 FR-1.5
2026-11-26 | model_calls + engine call events + /api/turns/:id/trace; Codex turn usage now sums per-response `last` | spec 035 phase 3 server; Codex undercounted turns with tools
2026-11-26 | chain.ts extraction, atomic chain writes, server-built trace rows/why, ChainStop union, pass helpers in contracts | code-quality review of spec 035
2026-11-26 | Codex commands/edits decided by shared policy.ts (approvalPolicy untrusted); load+restart test | spec 035 phase 4; Codex's model chose what to ask
2026-11-30 | server mode may serve the web build and sign browsers in by e-mail+password (cookie session, browser = device); desktop mode unchanged | owner decision, spec 037 (reverses spec 022 D11 for server mode only)
2026-11-30 | web build path is apps/web/dist (bun run build:web), not apps/desktop-tauri's output | spec 036 phase 4b rename
2026-11-30 | one queue owner, atomic turn end, allowed-tool set, SQL reads | server review fixes
2026-11-30 | server split: db.ts -> repo/, main.ts -> http/, runtime.ts -> runtime/ + turn-tools/ | files over 2000 lines, one closure each
2026-12-03 | same-route retry for passing provider failures | a failed network call went straight to failure when no backup route was set
2026-12-04 | reply keeps the facts its prompt carried; memory scorecard script | measure friction before changing how facts are kept
2026-12-04 | a forgotten fact is refused when learned automatically (same scope+owner, canonical text) | consolidation was only told not to re-propose it; the server now enforces it
2026-12-04 | teaching a forgotten fact again brings that row back active; a correction to a forgotten text changes nothing | the unique text per scope turned re-teaching into a silent no-op, and the correction edge had no test
2026-12-04 | learning a said fact is a table (LEARN_ON_SAID: active confirms, forgotten refuses on auto and restores when taught); one lookup per text, active first | the decision lived in two if-blocks inside addMemory; a forgotten fact now also makes every save read the forgotten rows
2026-12-05 | forgotten facts are kept and never purged; no memory eval holdout arm yet | the refusal of automatic re-learn depends on the forgotten rows; no metric decides a change yet
2026-12-05 | missing connector asks a zorel_connect approval (Connect card) instead of an error | agents explained at length instead of offering to connect
2026-12-06 | confined shells can't read the home or Zorel's data except the project, the agent's own folder, attachments and listed toolchains; every agent gets `<data>/agent-work/<agentId>` writable (ACP, Claude, Codex write only); container stays optional | owner chose to reinforce the sandbox instead of making the container the default; the sandboxes only restricted writes, so ~/.ssh and other projects were readable
2026-12-06 | one canonical fs-scope `confinement` (narrowest rule wins) adapted per engine; SECRET_PATHS and dataDir stay closed inside an ancestor project; policy by real path; `reach` required; per-tool caches only | review reproduced ~/.ssh readable with a project at ~ (Seatbelt last-match) and symlink escapes in Claude's Read
2026-12-06 | stall watchdog ignores turns with an open card; expire releases the waiter; waitFor restores running only via backToWork | QA: an open zorel_ask_user question let the 10-min stall fail the turn, then its detached waiter set "running" at the 30-min expiry and the chat showed "working" for hours
2026-12-06 | agent scope removed: agents act only in channels they are in and projects whose crew holds them; server enforces in validAgents/visibleTo; column dropped | owner: "Global" made no sense, an agent must be inserted into a channel or project
2026-12-06 | device-capabilities and server-mode e2e tests use freePort() instead of a random port in a fixed range | 13 flaky failures in the full run: a stray listener on the picked port answered the readiness poll before our server was up
2026-12-06 | spec 042 written: remove the Zorel agent, Create agent as platform feature, team tools gated by permissions.team | owner decision
2026-12-06 | spec 042 phase 1: Zorel agent removed (startup dropZorel HACK), POST /api/agents/draft stateless with locked fields, agent templates in contracts, tool-created agents join the channel too | owner: create agent is a platform feature, not an agent; any agent may still propose agents through the approval card
2026-12-06 | spec 043 phase 0 F1: fs-ops containment by real path, link-itself ops, fd-based read/write with O_NOFOLLOW, SECRET_PATHS refused | symlink inside a chat folder could read/write outside files
2026-12-07 | canonical path for every guard decision; Actor defaults to no principal; /api/terminals admin-only; public link limiter on peerOf + per-link wrong-password count; server browser destination filter; live room caps | security audit 2026-12-07 findings 1-5 and live-room low
2026-12-07 | team-routes and devices read ids with pathId (canonicalPath) | same path the guard and router use; split on the raw URL could differ
2026-12-15 | route-variants uses route-recorder.ts and waits for the route count to settle | the router fills after beforeAll, the old patch recorded 0 routes
2026-12-15 | docs/ARCHITECTURE.md §5 and §9.3 describe the parallel per-agent worker, retry, sessions and the real chain limits (3 mentions, stall 3, 30 chained turns, same 3, 2 h) | the doc still said one turn at a time and 3 hand-offs
2026-12-15 | turn continuation: one follow-up in the same native session after a network/timeout drop that already wrote or acted; `continuing` event | spec 046; the user had to type "continue" by hand
2026-12-15 | runawayGuard: same call 3x, same error 3x, 4 failures in a row (was 6), A-B-A-B over 8 steps; SAME_STEP_MAX removed | spec 047 item 3; the old 4x same-output rule became unreachable behind the 3x rule
2026-12-15 | approvals carry action_hash (sha256 of tool + canonical raw params); a yes for a changed action becomes a denial; decide takes an optional actionHash | spec 047 item 2 (phase 2); approval was bound to the id only
2026-12-15 | approval row ends denied on an action mismatch; Approval.actionHash on the wire and sent back by web/mobile; steps store tool + masked args at start (migration step_args) | spec 047 phases 3 and 4; row and event disagreed, clients could not send the hash, crash resume needs call + params
2026-12-15 | boot recovery resumes a running turn when safe (resumes < 2, no edit/run/tool/delegate step cut mid-flight): turns.resumes (migration resume_turns), `resumed` event, resume message built from persisted steps | spec 047 phase 5 (item 1); otherwise interrupted as before
2026-12-15 | crash resume closes steps left running/waiting as error + RESUME_REDONE output, excluded from prompt and seed | a cut read stayed running forever in steps after the resumed turn finished
2026-12-15 | e2e start-up waits via server-ready.ts (routes + migrations), bun default test timeout 30 s via preload, failover `clock.now` injectable, link/session expiry tests no longer use short real windows | route registration lags the listener: first request got 404 under load; real 400 ms limit window failed under load
2026-12-15 | session context limit configurable: preference sessionMaxContext (8 000–400 000, default 60 000), read per turn in engineStream; server only, no Settings control | owner asked for a tunable compaction threshold; no generic preference route exists, so no new endpoint
2026-12-15 | per-agent token budget per day/week/month (preference agentBudget:<id>): turn reserves an estimate at start (avg of last 10 turns, floor 2000), refused as budget_limit when it doesn't fit; released on end; reuses agentTokensSince for spent | owner asked for a per-period token cap with concurrent turns not overspending; monthlyTokens already exists but is per-month only and has no reservations
2026-12-15 | hourly cap on automatic routine turns (preference maxAutomaticPerHour, default 30, 0 = unlimited; counted from turns in the last hour) and quiet runs (reply exactly NOTHING_TO_REPORT: outcome quiet, no notice, its messages deleted, run kept) | owner asked to bound webhook/schedule turns per agent and to stay silent on empty runs
2026-12-15 | sessionMaxContext and maxAutomaticPerHour get Settings controls (Agents group) and routes PUT /api/preferences/session-max-context and /max-automatic; range moved to contracts SESSION_MAX_CONTEXT_RANGE; not added to the workspace bundle | owner asked for the two limits next to maxRunning/maxPerChat
2026-12-15 | token budget unified: agents.token_budget + budget_period (day|week|month) replace monthly_tokens and the agentBudget preference; ErrorCode.monthlyLimit and the post-turn monthly check removed; the profile shows "Token budget" with a period select, Usage paces against the period, bundles carry both (monthlyTokens read as a month) | owner asked for one per-agent limit with a period instead of two limits
2026-12-15 | the workspace bundle carries maxAutomaticPerHour and sessionMaxContext (optional keys, older bundles leave the target alone) | the two Settings limits were missing from export/import
2026-12-15 | token budget reservations: module-level Map, releaseCount and the read-again loop replaced by makeBudgets() per runtime (one Semaphore guards reads, check and release); clearReservations removed (tests build a fresh factory); run-turn builds the budget only when tokens > 0 and splits runTurn into preflight (resume seeding + budget gate) and continueAfterDrop (canContinue in named parts) | pure refactor: no global mutable state, one lock instead of retry loop
2026-12-15 | the four numeric limits are one LIMITS table (contracts/limits.ts); runtime/preferences.ts and runtime/recovery.ts split out of policy.ts, which re-exports them; bundle export clamps and import loops over the table | one table instead of four restatements; wire.json unchanged
2026-12-15 | quiet run deletes nothing: turns.quiet + turns.prompt_id set at queue; run-turn saves no reply for NOTHING_TO_REPORT and hides the prompt (messages.hidden) in the same write; turn-completed message nullable; userMessageAt/deleteMessages and the timestamp guess removed | a quiet run could delete a person's own message typed in the same window, non-atomically
2026-12-15 | hourly cap counts turns.automatic by turns.agent_id (set when queued by a routine run other than Run now, or its flow step) instead of the client_id join | the raw SQL join was fragile and counted by the routine's agent, not the agent that ran
2026-12-15 | routines.ts global home scope replaced by the RoutineFibers service (routine-fibers.ts), provided by RoutineScheduler; main.ts merges the routines api over it | module-level mutable state
2026-12-15 | live/rooms.ts forks through scoped-run.ts runForkIn(scope), which scopedRun is built on | one fork primitive instead of two copies
2026-12-15 | /login no longer links to /join; invites carry a browser link (`/join?code=`) | joining happens from an invite made in the platform, not by typing a code
2026-12-15 | sign-in pages are React routes served by the SPA fallback; POST /login /join /reset answer JSON ({ok:true} or {error}); web-copy.ts and the server-rendered pages removed | the app owns the screens and their words
2026-12-15 | browser_snapshot (readPage, browser-tools.ts) hides what is in password and card fields as "[hidden]" (isSecretField, browser.ts): also with a placeholder, in a frame, after "show password", and repeated on the page (values of 6+ characters). Any new text an agent reads from a page must go through readPage | the agent could read a password typed by a person
2026-12-15 | Browsers.notify drops a notice overtaken by a newer one; closing the shown tab clears its last picture and its secret-field flag | closing the only tab left it in the panel, and clicking it answered "No tab"
2026-12-15 | vault (spec 048): vault.ts (rules, routes), turn-tools/vault.ts (zorel_vault_list/login/request), repo/vault.ts; steer records its author; every browser tool result goes through mask | agents sign in to sites without seeing the password
2026-12-15 | vault_items has no last_used_at (the audit log has the uses); loginOrigin lives in contracts, shared by the server and the login dialog | over-engineering review
2026-12-15 | Dockerfile copies all of packages/, builds the web app (ZOREL_WEB_DIR=/app/web) and installs bubblewrap and socat; docker run needs --security-opt seccomp, apparmor and systempaths=unconfined | the image didn't build and agents had no sandbox in it
2026-12-15 | bwrap counts as there only when a sandbox really starts (bwrapPath, engines/bwrap.ts); Codex runs behind dataFence on Linux, which hides the data folder | a container has the program and not the namespaces; Codex could read vault.key
2026-12-15 | only an owner or admin gives an agent full access (mayGiveFull, access.ts): agent create/update/restore and approval cards answer AdminsOnly (403) | a member could give an agent the whole server
2026-12-15 | on a server the vault closes while an agent could read its file (vaultBlock, vault.ts; GET /api/vault/status) | the passwords and their key are both in the data folder
2026-12-16 | ListChanged has `pause`: PUT pause tells every open window | the paused banner
2026-12-16 | a live room with no state starts from the artifact's saved version (RoomsDeps.current), not from the empty document | a copy opened empty and the first key overwrote it
2026-12-16 | setup wizard: Docker is the default (installed from get.docker.com when missing), Tailscale the default access, nothing changes before the one confirmation, the agents' sandbox is tried as the service (AppArmor profile zorel-agents: bwrap alone in a direct install, Zorel's container by name in Docker, where a host path profile doesn't reach), optional `zorel-server signin claude|codex` | owner: one interactive curl that sets everything up
2026-12-16 | the Linux bundle ships the web app (ZOREL_WEB_DIR); Docker keeps the home in the zorel-home volume | a direct install had no web, and a container update lost the AI's sign-ins and ~ projects
2026-12-16 | bootstrap opens /dev/tty inside sudo; zorel.env belongs to root:zorel | on Ubuntu 24.04 (sudo use_pty) the wizard never got a key; `pair` as zorel could not read the file
2026-12-16 | update sets the running version aside (setup/update.ts): back by itself when the new one doesn't answer, or later from the wizard (`revert`); database copies in /var/backups/zorel; ZOREL_VERSION + GET /api/version (admins) feed the app's notice | an update that didn't start left the server down, and nobody knew a version was out
2026-12-16 | phone link: a socket needs a paired device, one of three paths, and a signature for a terminal; a removed phone's sockets close | audit 1: a device that only claimed could open a shell
2026-12-16 | preview is admins' (route and card); `decidable` is the one rule of who decides a card; recall and agent runs only from chats the reader sees; `projectOk`/`scopeOk` check membership; leaving a channel ends the person's sockets; the Telegram code only for admins | audit 2, 4-8, 10, 12
2026-12-16 | git in a project runs in the agents' sandbox (git-run.ts `local`); a push, a signature and gh run in a clean repository that never reads the project's config (`clean`); .git is closed to the Files panel and asks for an agent's edit | audit 3: core.fsmonitor, filters and hooks ran as the server's user. Push hooks (git-lfs' upload among them) no longer run from Zorel
2026-12-16 | the server's browser goes out only through a SOCKS5 proxy on loopback (egress-proxy.ts) that resolves once, refuses what isn't public and dials the address it checked | audit 9: redirects, WebSockets and rebinding names passed the old per-request guard
2026-12-16 | OAuth callbacks (connectors and Google) ask whoever agreed at the service to confirm whose Zorel it goes to, before the code is exchanged; not asked locally | audit 11: a sign-in link sent to a colleague connected their account to the sender
2026-12-16 | Effect 4.1.2 → 4.2.1 everywhere | owner: the latest Effect and its own modules
2026-12-16 | git is a service (`Git`, git.ts; git-run.ts builds it on effect/process ChildProcess, FileSystem, Cache), failing with GitFailed; a cancelled command ends with all it started; Docker runs with --init | owner: Effect for all server code. In bubblewrap `detached: false`: the process group would be waited for 1 s a command where nothing reaps
2026-12-16 | the setup wizard acts through a `Machine` service (setup/system.ts) and update.ts over it; an update asked to leave (Ctrl+C, SIGHUP) puts the old version back before it goes | the terminal library exits on Ctrl+C: the server was left stopped
2026-12-16 | `Computers`, the agents' tools, previews and ssh are Effects; a tool runs in one place (turn-tools/open.ts) and stops when its turn ends; `runToEnd` (command.ts) runs a program | owner: Effect for all server code
2026-12-16 | `GoogleCalendar` and `Agenda` are services (one each per server); Google goes through HttpClient with a 30 s limit, an expired token is refreshed once for all who ask; a connector sign-in is an Effect | owner: Effect for all server code; Google could hang a request forever
2026-12-16 | the agents' browser is made by `makeBrowsers` in a scope (no `Browsers` class); its page events start fibers of that scope; its tools are a table of Effects and stop between steps when the turn ends | owner: Effect for all server code
2026-12-16 | agent-desktop, the computer apps and the agent CLIs are Effects; downloads and their hash check are shared (download.ts); `makeClis` remembers the latest versions | owner: Effect for all server code; the two installers had copies of the same download
2026-12-16 | a new CLI has 1 minute to start the first time (was 5 s) | macOS checks a big program on its first start (Codex: 294 MB, ~4 s): a busy Mac refused a good update
2026-12-16 | `SecretStore.set` is an Effect that runs to its end once started; a keychain that cannot be read or cleared is logged (was silent) | owner: Effect for all server code; a keychain that failed looked the same as no key set
2026-12-16 | people, sessions, devices and the server's identity are Effects (auth.ts, devices.ts; `startSession` makes every session) | owner: Effect for all server code; Better Auth and WebCrypto stay promises behind it
2026-12-16 | once an invite or reset code is spent, joining, pairing and resetting run to their end even if the page or app leaves; a new password and the end of the other sessions go together | the request was cut when the browser left: the invite was spent with nobody signed in
2026-12-16 | installing a CLI or agent-desktop goes on when the screen that asked closes (`staysRunning`, scoped-run.ts); asking again joins it | as Effects of the request they stopped with it
2026-12-16 | provider accounts are Effects (accounts.ts): one map of sign-ins under way, a Cache for who is signed in; closing Zorel ends a sign-in left open; failed limit and model readings are logged | owner: Effect for all server code; an abandoned sign-in outlived Zorel, and the failures were silent
2026-12-16 | commits, pushes, pull requests, branches, worktrees and an agent computer restart go on when the screen that asked closes (`staysRunning`); only closing Zorel stops them | as Effects of the request they stopped halfway: a merge done but the worktree still on record
2026-12-16 | logs mask the longest secret first | a stored value that starts another left the rest of the longer one in the log (seen on Linux, where tests run in another order)
2026-12-16 | the server image has iproute2 (`ss`) | without it previews never found their port and the Servers list stayed empty in Docker
2026-12-16 | vectors.ts is Effects: the model loads in the runtime's scope, one fiber empties the queue, a failing model adds nothing to the turn | it failed the turn
2026-12-16 | the MCP hub (makeHub, ScopedCache) and gateway (makeGateway) are scoped Effects; a connection is dropped when its process ends, its session is forgotten or its sign-in is refused; a stopped turn cancels its call | dead connections stayed cached and stopped turns left calls running
2026-12-16 | editing or removing a connector, and removing a project, store first, then close the client, uninterruptible; meeting writes use staysRunning | a turn could reconnect with the old settings, and leaving halfway left things half done
2026-12-16 | a connector's new address, its removal and its project's removal forget everyone's sign-in on it (forgetSignIns, forgetConnector; SecretStore.names) | only the local person's was cleared: on a team server the others' tokens stayed and would go to the new address
