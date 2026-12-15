# 047 Engine hardening (repetition detector, approval bound to the action, crash resume)

Status: draft, 2026-12-15. Phase 1 (item 3, repetition detector) and phase 2 (action hash, server) implemented 2026-12-15; phases 3 and 4 implemented 2026-12-15; phase 5 implemented 2026-12-15. Owner decisions O2 to O8 confirmed 2026-12-15.
Owner asked for this spec after a review of how turns stop, ask and recover
today. Ideas only come from a review of other products' public designs; nothing of their code, copy or visuals is
taken. Implementation order: item 3, then 2, then 1 (smallest and most independent first). Spec 046 (turn
continuation) is being built in parallel in `apps/server/src/runtime/*`; this spec reuses its continuation prompt and
does not touch its files until 046 lands.

## Goal

Three holes in the turn runtime are closed without adding a model call anywhere:

1. A turn stuck repeating itself stops earlier and for more patterns than "same step 4 times".
2. An approval ("OK" or "Always") authorises exactly the action the person saw, never a different one that happens to
   share the tool name.
3. A turn that was `running` when the server died can pick up where it stopped, when that is provably safe, instead of
   losing its work.

## Today

- **Guards** (`runtime/policy.ts:76` `runawayGuard`, fed by `watch` in `run-turn.ts:105-109`): same step (kind, title,
  detail, first 500 chars of output) `SAME_STEP_MAX = 4` times in a row (`policy.ts:49`); `ERRORS_MAX = 6` failed steps in
  a row (`policy.ts:50`); a successful `edit` resets the streak and is never counted as a loop (`policy.ts:84-88`);
  `STALL_MS` = 10 min without an engine event, outside a pending approval (`policy.ts:36`, `run-turn.ts:111-121`).
  There is no check on a repeated call with changing output, a repeated error across different calls, or A-B-A-B.
  `docs/ARCHITECTURE.md` §5 "Turn guards" lists stuck, loop and failures only.
- **Approvals** (`runtime/approvals.ts`, table `approvals` at `schema.ts:398`): `waitFor` (`approvals.ts:24`) stores
  `summary`, `args` (masked, text), `preview`, `alwaysKey`, and waits on a `Deferred` keyed by approval id. `decide`
  (`approvals.ts:56`) resolves by id only; nothing ties the decision to the tool call that will run. The row keeps no
  raw params and no hash. "Always" saves `alwaysKey` on the agent (`approvals.ts:65-68`, `permissions.ts:165`
  `withAlways`); the key is a rule, e.g. `${server.id}:${tool.name}` (`permissions.ts:38`) or `"browser"`
  (`permissions.ts:70`), so it covers every later call of that tool whatever its params. Native commands and edits
  are decided in `engines/policy.ts` (`decideCommand`, `decideEdit`, `approvalFor` at `:107`), and the card says what
  runs; `MAX_CARD_TEXT` (`policy.ts:94`) refuses text the person cannot see in full.
- **Recovery** (`runtime/worker.ts:260-269` `recover`): every `running` turn gets a message with `partialText` and
  error `serverRestarted`, state `interrupted`; open approvals expire. The work after the last saved text is lost and
  the user must ask again. Persisted today as the turn runs: `partialText` on each text batch (`run-turn.ts:212`
  `savePartial`, `repo/visibility.ts:49`), and a `steps` row per tool step, inserted `running` at `run-turn.ts:145`
  (`addStep`) and closed with status and `output` at `:151` (`finishStep`). The `steps` table (`schema.ts:356`)
  stores kind, title, detail, files, status, changes, output, but **not the tool name or its params** (`tool` is null
  at `run-turn.ts:145`); `messages.steps` (the reply's copy, JSON) only exists after the turn ends.
- ARCHITECTURE §5 rule that stays: "Recovery on boot ... never repeats an uncertain side effect".

## Owner decisions

| # | Decision |
|---|---|
| O1 | No model call for any detection, hashing or resume decision. All three are pure functions with tests. |
| O2 | Repetition detector: the new rules stop the turn the way the current ones do (same `Stopped: ...` text, failure reason "runaway"). No warn-first round. (confirmed 2026-12-15) |
| O3 | Repetition detector: reading the same file 3 times is stopped like any call; a successful edit between the calls resets the count. (confirmed 2026-12-15) |
| O4 | Approval hash: a decision applies only when the canonical hash of tool name + params matches. A mismatch is a denial with a visible reason, plus an audit entry. |
| O5 | "Always allow" keeps binding to the rule key, not to the hash. The hash only binds the one call being approved. (confirmed 2026-12-15) |
| O6 | Crash resume: at most 2 resumes per turn, counted in the database so a crash loop cannot run forever. After 2, today's `interrupted` stays. (confirmed 2026-12-15) |
| O7 | Crash resume applies to a turn only when no side-effecting step was cut mid-flight. Which kinds count as side-effecting: `edit`, `run`, `tool` (MCP and Zorel tools), `delegate`; `read` and `search` do not. (confirmed 2026-12-15) |
| O8 | A resumed turn shows one line in the chat ("The agent continues after a restart"), through the `continuing` event 046 adds (`{ turnId }`), so no new event type. (confirmed 2026-12-15) |

## Rules

### 3. Structural repetition detector (implement first)

- Lives in `runawayGuard` (`policy.ts:76`), same input (the finished step), same output (a reason string or
  `undefined`), same wiring (`watch` in `run-turn.ts:105`). No signature change for callers.
- A "call" is `kind + title + detail` (what the engine reports; raw params are not available at this point). An
  "error signature" is the first 200 characters of the output with digits, hex ids and paths normalised, on a step
  with status `error` or `refused`.
- New rules, each with its own stop text:
  - **same call 3x:** the same call 3 times in a row, whatever the output. A successful `edit` resets, as today.
  - **same error 3x:** the same error signature 3 times in a row, even from different calls.
  - **4 failures in a row:** 4 steps with status `error` in a row (was 6).
  - **A-B-A-B:** in a window of the last 8 steps, the calls alternate between two distinct calls for at least 4 steps
    (A B A B) with no successful edit inside the window.
- Existing thresholds that stay: `SAME_STEP_MAX = 4` (same call and same output; it now only fires when the new
  3x rule did not, so it becomes a backstop and is kept), `STALL_MS` = 10 min, `RETRY.max` = 2, the successful-edit
  exemption. `ERRORS_MAX = 6` is replaced by the 4-in-a-row rule (confirmed 2026-12-15).
- ARCHITECTURE §5 "Turn guards" lists the four new rules and the thresholds that stay.

### 2. Approval bound to the action

- **Canonical JSON** of the action `{ tool, params }`: UTF-8; object keys sorted recursively by code point; arrays keep
  order; no whitespace; strings as given (no trimming); numbers as `JSON.stringify` does; `undefined` and function
  values dropped; `null` kept. Hash: SHA-256, lowercase hex, over that string. One pure function, no dependency
  (`Bun.CryptoHasher`), next to `approvalFor` or in a new `runtime/action-hash.ts`.
- Hash input is the **raw** params that will run, before masking (the row's `args` is masked and clipped to
  `MAX_CARD_TEXT`, so it cannot be hashed). The raw params never reach the row; only the hash does.
- The approval row gets `action_hash` (text, null on cards from before and on questions, `kind = "question"`).
  `askApproval`, `waitFor` and `requestApproval` take the hash from the request; `NativeApproval`
  (`engines/session.ts`) and `RunStepApproval` (`runtime/types.ts`) carry it.
- Where it is checked, so it is bound to what **runs**: the tool handler (native hook and each `turn-tools/*.ts`
  caller: `browser.ts:23`, `computer.ts:33`, `connectors.ts:21`, `remote.ts:31,40`, `access.ts:34,59`, `knowledge.ts:47`,
  `routines.ts:21`, `tasks.ts`, `team.ts:80`, `artifacts.ts:134`) recomputes the hash right before running and
  compares it with the row's. On mismatch it does not run, returns a denial with the reason "The action changed after
  you approved it", and writes an audit entry.
- `decide` (`approvals.ts:56`) accepts an optional `actionHash` from the client (the card shows the one it was drawn
  from). If it is sent and differs from the row's, the decision is refused (`ApprovalNotFound`-style, no state change), so
  a stale card cannot approve a newer call.
- "Always allow": unchanged rule, saved by `alwaysKey`. The call being approved is still checked by hash; later calls
  that the rule covers skip the card as today and need no hash (O5).
- Expired, denied and duplicate decisions keep today's behaviour (`resolveApproval` is the single writer).

### 1. Crash resume (implement last)

- `recover` (`worker.ts:260`) decides per `running` turn, in this order:
  1. `turns.resumes >= 2` (O6): today's path (message with `partialText`, `interrupted`).
  2. Any step of the turn with status `running` or `waiting` and kind in `edit`, `run`, `tool`, `delegate` (O7): today's
     path, because the call may or may not have happened. The ARCHITECTURE §5 rule is unchanged: an uncertain side
     effect is never repeated.
  3. Otherwise: `resumes + 1`, turn back to `queued` with `partialText` kept, the chat's worker is woken (the code
     already calls `ensureWorker` for `queued` turns after the loop).
- A resumed turn builds its prompt from what is saved: the chat transcript, the turn's `partialText`, and each step of
  the turn as a tool call plus its result (from the `steps` table). It sends the 046 continuation prompt (fixed English
  text, no language instruction): the server restarted; continue exactly where you stopped; do not repeat finished
  work or redo tool calls whose results you already have. The original user prompt is never re-sent.
- Persist what is missing for that: the `steps` table gets `tool` filled (it is null today, `run-turn.ts:145`) and
  `args` (the tool's masked params, clipped), so a result can be shown to the model as call + result. Written when the
  step starts, not when it ends, so a step cut mid-flight is visible as `running`.
- A step that finished (`ok`, `error`, `refused`) and is side-effecting is **safe**: its result is in the transcript
  and will not be repeated. Only a step still `running` or `waiting` blocks the resume.
- Open approvals at boot still expire (`worker.ts:270`); an expired approval is a refused step, which is not a block.
- Native engine sessions are lost with the process; resume always builds a fresh session from the saved transcript
  (sessionless path of `engineStream`), never from a native session id.
- Rounds: a resumed turn keeps its `roundOf`, so the round waits for it; only when it ends `interrupted` after 2
  resumes does `rt.chain(row, undefined)` run, as today (`worker.ts:264`).

## Design

### Migrations

One new migration folder in `apps/server/drizzle/` (format: `<timestamp>_engine_hardening/migration.sql` + snapshot,
as `20261207222315_artifact_folders`), generated with drizzle-kit, no data migration (dev rule):

- `turns.resumes integer not null default 0` (item 1; O6).
- `approvals.action_hash text` (item 2).
- `steps.args text not null default ''` (item 1; masked params, clipped to `STEP_RESULT_CHARS`).

Item 3 needs no migration. If phases ship separately, split into one migration per phase.

### Files touched (not exhaustive)

- 3: `runtime/policy.ts` (`runawayGuard`, two constants), `docs/ARCHITECTURE.md` §5.
- 2: new `runtime/action-hash.ts`, `schema.ts` (approvals), `db.ts`/`repo/*` (`addApproval`), `runtime/approvals.ts`,
  `engines/session.ts` (`NativeApproval`), `runtime/types.ts` (`RunStepApproval`), every `turn-tools/*.ts` call site
  listed above, `engines/policy.ts` (`approvalFor` carries the raw params and hash), contracts for the optional
  `actionHash` on the decide route, `wire.json` regenerated, web card sends the hash.
- 1: `runtime/worker.ts` (`recover`), `repo` (`addStep` stores `tool` and `args`, `resumes` increment), `runtime/run-turn.ts`
  (resume prompt path; coordinate with 046, which edits the same file), `schema.ts`.

## Tests

- 3 (`runtime.test.ts` or a new `policy.test.ts`, pure, no engine): same call 3x stops, 2x does not; same call with
  changing output stops at 3; same error from two different calls x3 stops; 4 failures stop, 3 do not; A-B-A-B over 8
  steps stops, A-B-A-C does not; a successful edit between repeats resets every counter; four successful edits do not
  stop (existing test stays); `SAME_STEP_MAX` backstop still works.
- 2: canonical JSON (key order independent, nested objects, arrays keep order, unicode, `undefined` dropped) gives the
  same hash for equivalent params and a different one for any change; a decision with a matching hash runs; changed
  params after approval do not run and write an audit row; `decide` with a wrong `actionHash` changes nothing;
  "always" saves the key and a later call with other params under the same key skips the card; a question card (null
  hash) still works; the secret in params never appears in the row.
- 1: fake-engine tests: crash with only a finished edit resumes and ends `completed`; crash with a `running` edit
  ends `interrupted`; crash with a `running` read resumes; third crash ends `interrupted` (`resumes = 2`); the original
  prompt is not re-sent; open approvals expire and do not block; a routed or chained turn keeps its round.

## Plan (ordered; each phase sized for one agent)

1. **Repetition detector (item 3). DONE 2026-12-15** (`SAME_STEP_MAX` dropped: unreachable behind the 3x rule). Pure change in `policy.ts`, tests, ARCHITECTURE §5. Gate: tests above pass.
2. **Action hash (item 2), server. DONE 2026-12-15** (see "Phase 2 notes" below).
   Original scope: `action-hash.ts` with canonical JSON tests, migration column, `addApproval`,
   check in each tool handler, audit. Gate: server tests; every call site in the list above covered.
3. **Action hash, wire and web. DONE 2026-12-15** (see "Phase 3 and 4 notes"). Optional `actionHash` on decide, `wire.json`, card sends it, error line for a
   changed action. Gate: contracts and web tests.
4. **Step persistence (item 1, groundwork). DONE 2026-12-15, `resumes` column left for phase 5.** `tool` and `args` stored on `steps`, `resumes` column. Gate: db tests.
5. **Crash resume (item 1). DONE 2026-12-15** (see "Phase 5 notes"). `recover` decision, resume prompt, `continuing` event reuse, tests. Starts after spec
   046 is merged.

## Phase 2 notes (2026-12-15)

Built: `runtime/action-hash.ts` (canonical JSON + sha256 via `node:crypto`), `approvals.action_hash` (migration
`20261215120114_action_hash`), `params` on `NativeApproval`/`RunStepApproval` (set by `approvalFor` and by every
`turn-tools/*` caller plus the routine connector step in `flows.ts`), `bound()` in `runtime/approvals.ts` (rehash after the
decision; mismatch = denial "The action changed after you approved it" + audit `approval.denied` reason `action-changed`),
`decide(..., actionHash?)` refuses a stale card with no state change. Tests: `runtime/approvals.test.ts` (same params,
changed, nested, added, key reorder, canonical form, stale hash, always by rule key, question null hash, expired).
Verified: the above tests, `bun run typecheck`.
NOT verified / deviations:
- The recheck rehashes the same params object the handler holds (a mutation between card and decision shows; a handler
  that rebuilds different params afterwards would not be seen). Handlers that run what they asked with are covered by
  construction; no handler was changed to recompute independently.
- Native engines: Claude SDK passes `input` (same object it then returns as `updatedInput`), Codex passes the command string
  or `{files, reason}` it read from the request, ACP passes `call.rawInput`. Whether the CLI runs exactly those params
  after the hook returns is NOT verified (no real session was run). Codex file-change params are paths from `item/started`,
  not the patch content.
- Routines (`flows.ts`): the connector step's `requestApproval` carries `params: args` and is rechecked in
  `requestApproval`; the "Ask me" step is a question (no hash). Resume of an approved routine step after a restart builds a
  new card, not covered.
- On a mismatch the DB row now also ends `denied` (phase 3 fix, `store.denyApproved`, decided_by rule, reason action-changed).

## Phase 3 and 4 notes (2026-12-15)

Phase 3 built: `Approval.actionHash` (optional, contracts, `wire.json` regenerated), optional `actionHash` on RPC `decide`, `ApprovalDecision` (`POST /api/approvals/:id`) and the phone's signed approve route (body field, outside the signed text); `packages/client` (`approvals.decide`, `chats.decide`), web chat and inbox, mobile `decideApproval` send the card's hash. A stale hash is refused as `ApprovalNotFound`, so clients show the existing "already decided or expired" line (no separate stale message: the server answers both alike). Row/event consistency: `store.denyApproved`.
Phase 4 built: migration `20261215130042_step_args` (`steps.args`), `addStep` stores masked, clipped `args`; native steps store `tool` = kind and `args` = files or detail; turn tools get the call's params through `ctx.step` bound in `open.ts` `call`. Not added: `turns.resumes` (phase 5).
Verified: `approvals.test.ts` (row read back denied/approved, card carries its hash), `db.test.ts` (started step has tool and masked args, args not on the wire), `bun run typecheck`, `bun run check:app`.
NOT verified: web/mobile behaviour on a real stale card (no UI test added; hash is never stale for one id in practice); a device approve with a hash was not exercised end to end; `args` for connector tools run through `routeCall` is the raw model params (masked), for native steps only what the engine shows (command or paths), not full params.

## Phase 5 notes (2026-12-15)

Built: migration `resume_turns` (`turns.resumes`), `resumable`/`resumePrompt`/`RESUME_MAX` in `policy.ts`, `store.requeueTurn` and `stepRowsOf`, `recover` in `worker.ts`, resume seed in `run-turn.ts` (`acc.text` = saved partial, finished steps kept on the reply), `resume` argument of `engineStream` (the message is appended as the last user message; the request stays in the transcript as history), event `resumed { turnId }` (contracts, `wire.json`, i18n `failover.resumed` en and pt-BR). Deviation: O8 said to reuse `continuing`; a new `resumed` event was used on the owner's request, so the 046 event keeps its own meaning. The 046 prompt idea is reused, not its text (it says "connection error").
Verified (fake engine, `runtime.test.ts`): text + finished read/edit resumes and completes, prompt carries the restart text, finished steps with results and the partial, original request appears once as history only; a running edit/run/tool/delegate stays interrupted and the engine is never called; third crash (resumes = 2) stays interrupted; paused boot leaves it queued with resumes 1. Migration applies on a fresh DB (every test boots one). Fix after a real-CLI crash test: on requeue, `store.closeOpenSteps` closes rows left `running`/`waiting` (only read-only kinds can be) as `error` with output `RESUME_REDONE` (no new status value); `finishedSteps` (policy.ts) keeps them out of the resume prompt and of the steps seeded on the reply. Test: after recover, no step row of the turn is `running`, and the prompt still lists only finished steps.
NOT verified: a real CLI session started from the transcript (ending in a user message that lists tool results as text, not as tool results); the `resumed` event reaching a client (published when the turn starts, not asserted; the web ignores it, so the i18n line is not shown yet); `maxRunning`/`maxPerChat` with a resumed turn (same worker path, no dedicated test); a retry inside a resumed turn resets the seeded text; steps seeded on the reply have `at` = saved text length (order against text unknown).

## Not verified (code reading only; nothing was run)

- Whether a real Claude or Codex session, started fresh from our transcript, behaves correctly with a transcript that
  ends in a tool result and no user turn (the resume path). The 046 phase 0 caveats apply too.
- That `finishStep` stores the full output (the clip at `STEP_RESULT_CHARS` is on `acc.steps`, `run-turn.ts:155`); it
  may be what the transcript should carry or may need its own limit.
- That every native tool call (Claude SDK `canUseTool`, Codex approvals) lets the runtime see the params that will
  actually run; if an engine can change them after the hook returns, item 2's guarantee is weaker for that engine.
- That `step.detail` is stable enough to be a call signature for MCP tools (it may hold a summary, not the params).
- The exact set of `turn-tools/*.ts` callers of `askApproval`/`waitFor` is from a grep; a caller built differently
  (for example `requestApproval` for routine flow steps, `approvals.ts:73`) needs its own check of where it runs.
- Whether another spec (046) changes `recover`, `run-turn.ts` or `steps` while this one waits; check before phase 4.

## Out of scope

- A warn-first round or any model-based loop detection.
- Binding "Always allow" to a hash (O5), or per-parameter allow rules.
- Resuming a turn whose side-effecting step was cut mid-flight, even with an idempotency key.
- Resuming from a native session id or restoring a dead CLI process.
- Changing `STALL_MS`, `RETRY`, or the continuation limit of 046.
- Routine flow steps and scheduled runs beyond what already shares these code paths.
