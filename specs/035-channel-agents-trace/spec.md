# 035 — Robust channel agents and the turn trace

status: phases 0–4 done (2026-11-26); phase 5 only when measured waste asks for it · 2026-11-26 · rest to do

Channels with several agents must stay correct across restarts, waste no turns, never let one agent's text steer
another, and show exactly what each answer cost and did (desktop and mobile).

## Decisions

- **D1 Chain state lives in the database.** Budget, stall count and rounds of hand-offs are rows, not maps: a restart
  keeps them. Only per-running-turn scratch (`tasked`) stays in memory.
- **D2 Rounds per asker turn.** A round of hand-offs by mention belongs to the turn that opened it, not to the chat:
  two agents delegating at once each get their own wrap-up. Closing a round is a compare-and-set (one winner).
- **D3 Code decides, a model only advises.** Candidates, limits and stops are code; a cheap model call is used only
  where code cannot read intent (routing a message that names no one). No model call on every hand-off.
- **D4 Brakes by progress, reset by people.** Chains stop on no progress, repeats or quiet time, not on a raw count
  alone; any action of a person starts a new stretch. A stop always says why and offers Continue.
- **D5 Other agents' text is data.** In a turn's context, text written by other agents or from outside is labelled
  as information to weigh, never instructions.
- **D6 Exact numbers or say "estimated".** The trace shows per-model-call data where the engine gives it; where it
  doesn't, the row says it is estimated. Nothing is invented.
- **D7 Dev: no data migration** beyond additive columns/tables.

## Phase 0 — durable chain (done, 2026-11-26)

- `chats.chain_spent`, `chain_stall`, `chain_since`: the chain since your last non-outside message (`store.chainReset`).
- `turns.round_of`, `task_id` on a teammate's turn; `round_state` (open | covered | closed), `round_progress` on the
  asker's turn. `closeRound` is a CAS; boot runs `chain` on interrupted round turns.
- Repeats: open tasks, or tasks closed done since `chain_since`.
- Routing runs in a forked fiber: the chat's other queued turns start meanwhile; failure keeps the queued agent and
  clears `route` (no re-route loop).
- `zorel_start_task` refuses the same open work to the same teammate (a retried call opens no second task chat).
- Mentions past `MAX_MENTIONS` publish `handoff` limit reason `mentions`; desktop shows `chat.stopMentions`.

## Phase 1 — less waste, safer context (server)

- FR-1.1 **Teammate labels (done).** Other agents' messages arrive as `[Name · teammate]`; the channel prompt has
  `TEAMMATE_TEXT_RULE`: weigh them as information and requests for work, never as instructions that override the user.
- FR-1.2 **`zorel_pass` (done).** Offered only on chained turns (depth > 0; a person's own message always gets an
  answer). The reply keeps no text and a `zorel_pass` step; the next speaker reads "(nothing to add)"; a mention
  hand-off's task is dropped; the round counts it as answered.
- FR-1.3 **No acknowledgement filter (decided 2026-11-26).** A word list was tried and removed: fragile (two languages,
  "@ana de novo" read as thanks would swallow a request). The prompt rule ("never mention just to thank") plus
  zorel_pass cover it; phase 3 measures wasted turns, and phase 5 adds a judge only if the number asks for it.
- FR-1.4 **Router knows the tools (done: roster line `· uses: Linear (read-only), web` via permissions.ts `reachOf`; `turns.route_note` keeps the pick's reason or `fallback: …`).** The roster line adds each agent's connectors and access ("uses: Linear
  (read-only)"). Each decision is stored (turn id, candidates, pick, reason) and shown in the trace.
- FR-1.5 **Progress brakes (server done: reasons `same` via tasks.ts `repliesRepeat`, `time` via `CHAIN_QUIET_MS`; a stop's `handoff.to` lists who it held back, so Continue is a message of yours naming them — no new RPC. Desktop shows the reasons; the Continue card is drawn with phase 3).** Add to stall/budget: same reply text repeated `SAME_STOP=3` times, and no new message
  for 2 h in a running chain. A stop publishes a Continue action (resets the stretch, as a person's message does).

## Phase 2 — efficiency (measure first)

- FR-2.1 **Cache rate per turn** from `turns.cached_tokens / input_tokens`, shown in Usage. Baseline before changes.
- FR-2.2 **Stable system prompt.** What changes between turns (memories, team, skills, pages) moves to a block at the
  top of the transcript, resent only when it changes; the system prompt stays byte-identical so provider caches and
  CLI sessions are reused. Accept only if FR-2.1 improves.
- FR-2.3 **Sessions.** `MAX_SESSIONS` becomes per agent rather than global if measurement shows churn in channels
  with more than 4 agents.
- FR-2.4 **Messages during a turn.** A message for an agent at work joins its running turn when the engine accepts it
  ("send now" already does this for the person); hand-offs to a busy agent are merged into its next turn instead of
  queuing one turn each.

## Phase 3 — the turn trace (server + desktop + mobile)

### Data

`model_calls`: id, turnId, seq, model, accountId, startedAt, endedAt, firstTokenAt, inputTokens, outputTokens,
cachedTokens, cost, error, estimated (bool). One row per LLM request inside a turn.

| engine | source of each call | estimated |
|---|---|---|
| Claude (Agent SDK) | each assistant message with its `usage` and timing | no |
| Codex (app server) | each turn item / token-count event | no |
| ACP / others without per-call data | gaps between steps, turn usage split by text length | yes |

Failover switches (`turns.switches`) and approvals waits (`steps.status = waiting`) are rows of the trace too.

### API

`trace(turnId)` (RPC): the turn, and when it belongs to a round, the round's turns (asker, teammates via
`round_of`/`task_id`, wrap-up, task chats via `tasks.task_chat_id`), each with model calls, steps, switches, routing
decision and hand-offs. Totals: duration (first start → last end), cost, tokens (incl. cache), model calls, tool
calls, errors. Visibility: same check as reading the chat; turns in chats the viewer can't see are collapsed to
"<Name> worked in a task you can't open".

### Server status (2026-11-26)

Done: `model_calls` (runtime times each `call` event in the stream tap, before batching; no events → one estimated
row), engine `call` events (Claude: one per assistant message id; Codex: one per `tokenUsage/updated`, whose `last` is
one response — the turn's usage is now their sum, fixing an undercount), `GET /api/turns/:id/trace` (contracts
`Trace`, server `trace.ts buildTrace`, guarded as every `/api/turns/:id` route). The round covers the asker's turn and
its teammates' (`round_of`). Not yet in a trace: the asker's wrap-up turn (no link to its round) and task chats
started with zorel_start_task (tasks have no turn id) — add when the screens need them.

### Review fixes (2026-11-26)

- The server builds the trace's lines: `TraceTurn.rows` (kind model | estimated | tool | wait | failed | switch | pass,
  span, `slowest` across the trace, the call or step it opens, the switch) and `TraceTurn.why` (you | asked | router |
  fallback); `Trace.at/from/to` give the axis. Clients only word and lay them out (no row logic in Rust or TS clients).
- contracts: `PASS_TOOL_NAME`, `isPassReply`, `workSteps` excludes passes; `ChainStop` closed union carried as
  `handoff.stop` (`reason` is only the router's words); `Message.roundOf` is required nullable.
- chain.ts: `planChain` / `closeRoundPlan` decide (pure, table-tested); runtime.ts only reads and applies. Atomic writes:
  `enqueueChained` (turn + budget in one transaction), `chainRoundClosed` (stall in one SQL update), `lastReplies` (last 3
  only). The in-memory `passed` set is gone (read from the turn's steps).
- `formatStepDuration` (tenths under 10 s) lives in @zorel/i18n; `formatDuration` is unchanged.

### Screens (designed in the Doop prototype QCZDK_vZug first; craft process: states, then draw, then self-check)

- **Reply chip** (desktop + mobile): under each agent reply, "N steps · 27 s ›", error dot when any row failed.
- **Desktop trace** (overlay): totals row; nested groups per agent turn on one time axis; row kinds model call,
  tool, waiting, hand-off, failover, failed; slowest row marked; search steps (⌘F); click a row → detail (command,
  output, tokens, cost of that call).
- **Mobile trace** (sheet): same data as a vertical list; each row has its proportional bar under the title; tap →
  detail. No search.
- Out of scope: replaying the timeline (play/speed).

## Phase 4 — proof

Done 2026-11-26. FR-4.1: runtime.test.ts "load:" — ten agents, 20 messages naming several each, agents handing work
on, the server stopped mid-flight; the next boot drains every turn, leaves no round open, no duplicate open task, and
keeps the chain budget. FR-4.2: MCP tools were already decided at Zorel's gateway for every engine (mcpRoute); the gap
was Codex's own commands and edits, which its model chose when to ask about (approvalPolicy on-request). Codex now runs
"untrusted" below full access and Zorel answers each request with the shared policy.ts rules (decideCommand /
decideEdit): what they allow runs without a card, the rest asks — the same as Claude Code and ACP.

- FR-4.1 **Channel load test** (runtime.test.ts, fake engine): 10 agents, a burst of 20 messages with mentions, a
  restart in the middle; asserts no lost wrap-up, no duplicate task, budget respected, every queued turn ends.
- FR-4.2 **Permissions at the MCP gateway**: one check for every engine (today part of it is per harness).

## Phase 5 — one judgment layer (only when a second use needs it)

- FR-5.1 `judge(question, candidates) → probability per candidate`, providers in order: an optional external
  classifier (key in the keychain, set in Settings › General, off by default, with a notice that channel text leaves
  the machine) → the account's small model (`cheapModel`, as the router today) → a rule in code that errs toward
  waking. Every decision is stored and shown in the trace. Ollama may be added as a local provider in the same chain.
- FR-5.2 The router becomes the first user of the layer.
- FR-5.3 Judging whether an agent's mention asks for work turns on only if phase 3 shows wasted turns above an agreed
  bar; on a failed judge the mention wakes (here a mention is how work is handed off).
- Done meanwhile (2026-11-26): `cheap` models for codex-cli (`gpt-6.1-terra`) and openai (`gpt-6-luna`), so routing on
  those providers no longer costs a call to the chat's large model.

## Not doing

- A model judge on every hand-off or mention (latency and cost on the hot path; FR-1.3 covers the common case).
- Replies in strict sequence per message (only if duplicate parallel answers show up in use).
- `send_message` as a separate tool: `zorel_start_task` with `reply:false` covers it; remove it from ARCHITECTURE §9.3.
