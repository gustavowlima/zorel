# 046 Turn continuation (finish a reply the connection cut off)

Status: draft, 2026-12-15. Not implemented. Owner asked for this spec after a review of how turns fail today
(`apps/server/src/runtime/run-turn.ts`). Ideas only come from a review of another product's public changes; nothing of
its code, copy or visuals is taken.

## Goal

A turn that loses its connection after it already wrote text, or already ran tools, is finished by asking the same
agent to continue once, instead of failing the turn or throwing the written work away.

## Today

- `run-turn.ts` retries a turn (`RETRY.max` = 2, backoff with jitter) only when **nothing was acted on**
  (`!result.acted`) and only on the **last** route. Each retry drops the partial text and steps and starts over.
- A turn that already edited a file or ran a command (`acted`) is never retried or failed over, so a dropped stream
  ends it as `failed` with the partial text saved. The user must write "continue" by hand.
- Failover also drops the partial text (it only runs before any action).

## Owner decisions

| # | Decision |
|---|---|
| O1 | One continuation per turn, no more. A second drop shows the error as it does today. |
| O2 | Failures that qualify: `network` and `timeout`. `rate_limit` stays with the existing retry/failover. `limit`, `billing`, `auth`, `unavailable`, stall and runaway guards never continue. (open: confirm) |
| O3 | A continuation is not a new turn: same turn row, same message, no new chain budget spent, no new `queued` event. |

## Rules

- Qualifies only when: the attempt failed with a reason in O2, the turn produced output (text or steps) in this
  attempt, the engine has a live native session (`engines.hasSession`) that can take a follow-up, and the turn has
  not used its continuation yet.
- Does not qualify when: the user stopped the turn, the failure came from the stall or runaway guard, the turn is a
  failover candidate that has not acted (existing failover wins, as today), or the engine is sessionless (it cannot
  continue; today's behaviour stays).
- The follow-up prompt is fixed English text, no language instruction (project rule): the reply was cut off by a
  connection error; continue exactly where it stopped; do not repeat finished work or redo tool calls whose results
  you already have.
- Text and steps already collected are **kept**: the continuation appends to `acc.text` and `acc.steps`. The saved
  message is one reply. `timing` keeps running (no reset), so "Replied" covers the whole thing.
- Safety: continuing never re-sends the original prompt, so it cannot repeat a side effect by itself. The prompt
  tells the model not to redo tools; steps already run stay in the transcript it continues from.
- The chat shows one line when it happens ("The agent continues", i18n key in `packages/i18n`), through a new
  event `continuing` (`{ turnId }`) in `packages/contracts` events; `wire.json` regenerated. Clients that do not know
  the event ignore it.
- Audit/log: `Effect.logInfo("continuing", { model, reason })`, same style as `retrying`.

## Design

1. `runtime/policy.ts`: `CONTINUE = { max: 1 }` and `worthContinuing(reason)` (O2), next to `RETRY`.
2. `run-turn.ts`: after the existing retry loop, if `acc.error && result.failure && worthContinuing(...) && produced
   && sessionAlive && !continued`, publish `continuing`, clear `acc.error`, run `attempt` again with the continue
   prompt as the turn's only new message, without the reset the retry loop does. Mark `continued = true`.
3. `runtime/sessions.ts` `engineStream`: accept a prompt override (the continue text) and skip the transcript of new
   messages for that call; the session's `seen` watermark is unchanged.
4. Failure accounting stays: `actedAny` is OR-ed across attempts; failover is not tried after a continuation.
5. Tests (`runtime.test.ts` with the fake engine): a drop after text keeps the text and ends `completed`; a drop after
   an edit continues once; a second drop ends `failed` with the error; `limit` and a stall never continue; a
   sessionless engine behaves as today; a user Stop never continues.

## Phase 0 (spike before code)

Check, per engine, that the session is still usable after a dropped connection: Claude SDK (`session.alive()` after a
network error), Codex app-server (`thread` after `stream disconnected`), ACP. If an engine's session dies on a drop,
it is excluded and listed here. NOT verified yet.

## Out of scope

- Configurable continuation count, or continuing on usage limits.
- Continuing routine or flow runs differently from chat turns (they use the same path).
- A configurable compaction threshold (separate item: today `SESSION_MAX_CONTEXT` is fixed at 60k tokens).
- Per-agent hourly cap for automatic entries and quiet routine runs (separate specs).
