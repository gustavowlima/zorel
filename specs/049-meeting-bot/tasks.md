# Tasks: Meeting bot (049)

Each phase ends with `bun run check:app`, the touched suites and `git diff --check` green. Server code is Effect 4 and
Bun APIs. No test sends a message to a real model or opens a real call except the canary the owner runs.

## Phase 0 — Spikes (no product code; results are written into spec.md)
- [~] T000 S1 audio tap: done on macOS with a loopback fixture (results in spec.md); open: Windows, Linux, a headless server, and real Meet.
- [~] T001 S2 speech engine bake-off: done on synthetic pt-BR and en, default picked (Parakeet v3 int8); open: real call audio.
- [~] T002 S3 guest flow: anonymous guest refused on the owner's Workspace meetings (see spec); open: bot account entering them, notice in chat, labels table.
- [ ] T003 S4 bot account on a server: sign-in view, cookies-only profile restored for five calls, in-organization and outside accounts, expiry, guest refusal from the server's address.

## Phase 1 — Contracts and the state machine
- [~] T100 `packages/contracts/src/meetings.ts`: states, failure reasons, `Meeting`, `Segment`, `MeetingItem`, `cleanName`, `meetingKey` (done; names are prefixed because `Meeting*` and `FailureReason` already exist). Routes FR-001 (`POST/GET /api/meetings`, `GET/DELETE /api/meetings/:id`) and their access matrix entries are done; a call on a server with the bot disabled ends `unavailable` (`meetings/runner.ts`). Open: the admin settings routes `GET/PUT /api/settings/meetings`.
- [~] T101 Tables, migration and repo done (`repo/meetings.ts`; the link arrives sealed, only its hash is searched; `interruptLiveMeetings`). The URL is sealed with the `meetings-key` secret and found by an HMAC of its key; `MeetingBotLive` is part of `AppLive` (boot recovery runs there).
- [x] T102 `meetings/bot.ts`: `MeetingBot` with a counter limit (changeable while calls run, so not a fixed `Semaphore`), one `Scope` per session, stop via `Deferred`, hard limits, tests on `TestClock`. The 15 min of silence count any pause in speech, whoever is in the call.

- [ ] T103 Server mode: owner person on every row, recipients, URL dedupe across people (M14), per-person hours/day, admin limits (`meeting_limits`), access matrix entries (per-caller routes, admin-only settings), activity log without link or words.
- [ ] T104 Isolation: throwaway Chromium profile per call, unprivileged user, reuse `browser-guard.ts` / `egress-proxy.ts`; updater and restart wait for live calls.

## Phase 2 — The bot account and the audio port
- [x] T105 `meetings/audio.ts`: `AudioSource` port, energy-based `Chunker` (6 s minimum, 20 s maximum, cuts at pauses, speaker change, overlap on a hard cut), `fixtureSource`. The silence detector is plain RMS: S2's real VAD replaces `rms` later.
- [~] T106 Dedicated-account cookies can be imported into the server vault and loaded into a fresh browser context. Open: sign-in setup and verified cookie renewal. `BotAccount` service (M15): sealed cookies-only store, per-call throwaway profile copy in and renewed cookies back, never overwrite a good sign-in with a signed-out one, `--allow-browser-signin=false`, one live call per account.
- [ ] T107 Sign-in view: visible window on a desktop; on a server a remote view behind the admin's session and a one-time key, no debugger attached, nothing typed is logged; status and "sign in again" in Ajustes › Reuniões (FR-010); the account's organization rules in words.

## Phase 2b — The bot (Google Meet)
- [~] T110 Meet driver opens a fresh Chromium, joins as a guest or with provisioned cookies, handles the waiting room, observes participant count and chat, and leaves on close. Open: live canary, active speaker and the documented guest retry policy.
- [ ] T111 `labels.ts` table, `hl=en`, fixture pages for every state, `PageNotRecognised`.
- [x] T112 Start audio after admission and stop it through meeting details.
- [ ] T113 Knock-budget `Schedule` (M20, includes the one-knock-after-a-closed-gate rule) and the reasons that end a session (`refused`, `captcha`, `signin_required`, `bot_blocked`).
- [ ] T114 `bun run meet:canary <link>` (owner-run, prints states and labels that no longer match).

## Phase 3 — Audio and transcript
- [~] T120 `BotTap` (synthetic browser track verified, live Google Meet still open): in-page audio tap (remote tracks, mix, 16 kHz mono) delivered as a `Stream<PcmFrame>`; remote video off.
- [ ] T121 VAD and speaker-change chunking (target 6–12 s, max 20 s, small overlap removed by text).
- [~] T122 Parakeet v3 int8 via `sherpa-onnx-node`, pinned model download with SHA-256, one recognizer, bounded browser buffer and gap markers. Local English fixture verified. Open: compiled distribution and cross-platform validation, Whisper fallback.
- [ ] T123 `TranscriptStore`: write-before-release, live segment feed to clients (the existing changes channel).

## Phase 4 — Notes and autonomy
- [ ] T130 `Notetaker`: the meeting's notes document from session start, updated on a fixed interval with a per-meeting model ceiling; `[#seq]` citations; `meeting_notes` table.
- [ ] T134 "Salvar em Artefatos": promote the same document to a folder (no copy), optional transcript, back-link, delete rules; tests for promote, delete before and after, recipients' read.
- [ ] T135 Meeting page, two columns: chat with the agent (untrusted context), Transcrição tab, live notes editor, Itens tab, people avatars; V1.1 note for co-editing and the agent's cursor.
- [~] T131 Local fallback extracts explicitly announced items and cites the transcript. Open: schema-validated model extraction with an untrusted block.
- [ ] T139 Publish `meeting.started`, `meeting.ended`, `meeting.failed`, `meeting.items_ready` through `recordSignal()` (`source: "zorel"`, no words or links in the payload); test that nothing else carries meeting events.
- [ ] T132 Signal `meeting.ended` and the suggestions (task per action, follow-up draft, next meeting); accept creates the task in a private channel (A10).
- [ ] T136 Reuniões list and search (M19) and the agent tool `meeting_search` (per-caller reads, source cited); i18n.
- [ ] T137 (V1.1) In-call answers (M18): chat trigger by typed text or name, restricted context, no-effect tool set, owner-only default, rate and model ceiling; injection fixtures that try to read memory or start an action.
- [ ] T138 (V1.1) Other documents made on request inside the meeting scope (board, plan), promotable like the notes.
- [ ] T133 Agent tools `meeting_join`, `meeting_leave`, `meeting_status`, `meeting_read_live`; setting "Create tasks from meetings on my own" (off).

## Phase 5 — Agenda and screens
- [ ] T140 Agenda rule per person and per-event override; due-time job; `ask_before` card; lift A7 and A10.
- [~] T141 Agenda shows manual start from a Meet link, recent meetings, live status, transcript, explicit decisions and other items, and a stop action. Open: dedicated page, persistent live card and Agenda rules.
- [ ] T142 i18n en and pt-BR; phone list, notes, "Sair da reunião" and starting a call (against a server).
- [ ] T143 Ajustes › Reuniões for admins (on/off, sessions at once, hours per person, speech model, what this machine can host); the live call in Ajustes › Processos; the server installer's Chrome question.

## Phase 5b — Models in settings
- [x] T140 Ajustes › Reuniões › Modelos: choose the speech model (Parakeet v3, Whisper Base, OpenRouter), download with progress and delete the local ones; the summary model that "Revisar com IA" starts with, in the app's model picker.
- [x] T141 OpenRouter as an opt-in speech engine: the key in a dialog (same key as Provedores), the model chosen from OpenRouter's audio catalog (recommended one offered, none assumed), nothing sent before both exist; the screen says the audio leaves the server (M4).

## Phase 6 — Hardening
- [ ] T150 Logs without names, links or words; metrics on the live card; kill switch per platform.
- [ ] T151 Cross-platform run on macOS, Windows and Linux, and a headless Linux server (direct and Docker); resource numbers written back into FR-008.
- [ ] T152 Notes in `.agent/memory/meetings.md` and its changelog.

## Later (V1.2, after the bot is live on a server)
- [ ] T160 Recording from the person's browser (`getDisplayMedia` tab audio plus microphone, two channels, 16 kHz pieces cut at pauses, numbered, notice copied at every start); Chrome and Edge only, the dialog says where it works.
- [ ] T161 Import Google's own transcript through the Meet REST API with the person's OAuth (scopes asked only when the person turns it on); text goes straight to the notes pipeline.
- [x] T142 Notes and items are written by a model when the meeting ends (never by phrase matching): long transcripts are read in windows and merged; every point must cite a real transcript line or it is dropped; the model is the Summary model setting (or the first available); a switch turns the automatic run off and the meeting page offers "Gerar notas"; a run that fails leaves the notes empty and says so. The transcript is sent to the chosen model (the screen says so).
- [x] T143 A finished meeting with actions or questions offers one suggestion ("Resolver os itens de …", only for people with suggestions on); Iniciar gives an agent the quoted items, which sorts them with the person (reminder, task, a connected app's tool, or nothing) after reading their memory, creates only what they approve, and offers to keep a repeated choice as a rule (zorel_remember). Open: a dedicated triage card, notify-only reminders, calendar and to-do destinations written by the server.
- [x] T144 `zorel_meetings` (M19): agents list, search and read the asking person's own meetings (notes, points, matching transcript lines), read-only, size-capped, with what was said marked as quoted data; a meeting of someone else reads as not found.
- [x] T145 Reminders (`zorel_routines` action `remind`): a one-time routine whose flow is a trigger and an "Ask me" step, so at the set time a card asks the person (and Telegram when paired) and no model runs; the person approves it first and a past time is refused before any card. The meeting triage offers it for items with a date.
