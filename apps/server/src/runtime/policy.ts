// The runtime's pure parts: stored settings parsed, the runaway guard, the reply's timing and the constants turns run by.
import { type Agent, type FailoverTarget, type FailureReason, MAX_RUNNING_DEFAULT, type Step } from "@zorel/contracts"
import type { AgentOverride, ApprovalOutcome, ChatEvent } from "@zorel/contracts/events"
import { Cause, Duration, Effect } from "effect"
import { Busy, NotFound } from "../chat.ts"

export const MAX_RUNNING_KEY = "maxRunning"
// The preference as stored ("" or absent: the default); never negative.
export const parseMaxRunning = (stored: string | undefined | null): number => {
  const n = stored === undefined || stored === null || stored === "" ? MAX_RUNNING_DEFAULT : Number(stored)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : MAX_RUNNING_DEFAULT
}
// How many of one chat's agents may work at once (Settings › General; 0 = no limit, the default).
export const MAX_PER_CHAT_KEY = "maxPerChat"
export const parseMaxPerChat = (stored: string | undefined | null): number => {
  const n = Number(stored ?? 0)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
}
// The default backup models (Settings › General, §6.1), as JSON; unreadable or absent: none.
export const FAILOVER_KEY = "failover"
export const parseFailover = (stored: string | undefined | null): FailoverTarget[] => {
  try {
    const list: unknown = JSON.parse(stored ?? "[]")
    return Array.isArray(list) ? list.filter((t): t is FailoverTarget => typeof t?.model === "string" && (t.accountId === null || typeof t.accountId === "string")) : []
  } catch (e) {
    Effect.runSync(Effect.logWarning("the default backup models are unreadable; using none", { cause: String(e) }))
    return []
  }
}
// A turn's backups: the agent's own list when it has one, else the default list (empty: no failover).
export const backupsOf = (agent: Agent | undefined, global: ReadonlyArray<FailoverTarget>): ReadonlyArray<FailoverTarget> =>
  agent && agent.failover.length > 0 ? agent.failover : global
export const WAITING_SLOT = "Waiting for a free slot"
export const MAX_SESSIONS = 8 // live engine processes; the least recently used one closes first
// APPROVAL_MS (engines/session.ts): a card expires in 30 min and counts as denial
export const SKIP_MS = 10 * 60_000 // §6.1: a route that failed (not a limit) is skipped this long
// An engine that sends nothing for this long, with no approval waiting, is treated as dead (its process may
// have died without the SDK noticing): the turn fails as "unavailable", so failover can take over.
export const STALL_MS = 10 * 60_000
export const QUIET_AFTER = Duration.minutes(10) // a chat this long without a turn learns from its latest messages
export const SESSION_IDLE_MS = 55 * 60_000 // the provider's prompt cache lasts an hour: past it, going on costs what starting over does
export const SESSION_MAX_CONTEXT = 60_000 // input tokens; past it, the next turn starts a fresh session from the summary
export const MEMORY_NOTE_MAX = 2_000 // characters of memory changes carried as a note before the session starts over with them
const SAME_STEP_MAX = 4 // the same step with the same result this many times in a row: a loop
const ERRORS_MAX = 6 // this many failed steps in a row: stuck

// A passing provider failure (the network dropped, a call timed out, a short rate limit) is tried again on the same route
// before the turn gives up, but only when no other route is left to move to and nothing was acted on. Not a limit, billing or
// sign-in problem, and not a stalled engine ("unavailable"): waiting does not fix those.
export const RETRY = { max: 2, baseMs: 1_000 } // mutable so tests need not wait
const RETRYABLE: ReadonlySet<FailureReason> = new Set(["network", "timeout", "rate_limit"])
export const worthRetrying = (reason: FailureReason): boolean => RETRYABLE.has(reason)
// A reply the connection cut off after it wrote or acted is finished by asking the same session to go on, once (spec 046).
// Only a network drop or a timeout qualifies: the other failures are not cured by asking again.
export const CONTINUE = { max: 1 }
const CONTINUABLE: ReadonlySet<FailureReason> = new Set(["network", "timeout"])
export const worthContinuing = (reason: FailureReason): boolean => CONTINUABLE.has(reason)
export const CONTINUE_PROMPT = "The reply was cut off by a connection error. Continue exactly where it stopped. Do not repeat work that is already finished, and do not redo tool calls whose results you already have."
/** The wait before retry number `n` (0 first): doubles each time, plus up to half again at random so turns do not retry in step. */
export const retryDelayMs = (n: number, random: number = Math.random()): number => Math.round(RETRY.baseMs * 2 ** n * (1 + random / 2))

// A decision on an approval card, as its waiter gets it.
export type Decision = { readonly outcome: ApprovalOutcome; readonly reason: string | null; readonly overrides: ReadonlyArray<AgentOverride> }
// A waiting status whose card is a question (zorel_ask_user): the app says "asks you" instead of "waits for your OK".
export const QUESTION_LABEL = "question"

// Background work (learning, the memory map) that must not stop the chat, and must not fail unseen either: an
// expected "already running" or "chat gone" ends quietly; anything else is logged once, masked like every log line.
export const quietly =
  (what: string, chatId?: string) =>
  <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<void, never, R> =>
    self.pipe(
      Effect.asVoid,
      Effect.catchCause((cause) => {
        const e = Cause.squash(cause)
        return e instanceof Busy || e instanceof NotFound ? Effect.void : Effect.logWarning(`${what} failed`, { ...(chatId && { chatId }), cause: Cause.pretty(cause) })
      })
    )

// Runaway guard of one turn: it watches finished steps and says why to stop, if it should.
// A step is its kind, title and the start of its output; a different step or a success resets the counts.
export function runawayGuard() {
  let last = ""
  let same = 0
  let errors = 0
  return (step: { kind: string; title: string; detail?: string; status: string; output: string }): string | undefined => {
    errors = step.status === "error" ? errors + 1 : 0
    // A successful edit (not a refused or failed one) changes the file, and its output is always the same "updated successfully": repeating it
    // is progress, not a loop (four edits to one file in a row stopped a real turn). It also breaks a streak.
    if (step.kind === "edit" && step.status === "ok") {
      last = ""
      same = 0
      return undefined
    }
    // The detail (the command) is part of the identity: two different commands can share one summary.
    const sig = `${step.kind}\u0000${step.title}\u0000${step.detail ?? ""}\u0000${step.output.slice(0, 500)}`
    same = sig === last ? same + 1 : 1
    last = sig
    if (same >= SAME_STEP_MAX) return `Stopped: the agent ran "${step.title}" ${same} times in a row with the same result.`
    if (errors >= ERRORS_MAX) return `Stopped: ${errors} steps in a row failed.`
    return undefined
  }
}

// Times the two things an engine does between its tools: reasoning and writing the answer. They are saved as two
// steps ("thought" first, "reply" last) so a finished reply shows where its time went. For the reader only: they
// are not in the runaway guard (it never sees them) and not in the transcript (only `run` steps go there).
// Neither has an end event: reasoning runs from its first sign to the next text or step; writing, from its first
// text to its last before the next step or reasoning (so a tool's time in between is not the reply's).
export function replyTiming() {
  let thinking = false
  let thoughtMs = 0
  let thinkSince: number | undefined
  let wrote = false
  let writtenMs = 0
  let writeSince: number | undefined
  let lastText = 0
  const closeThought = (now: number) => {
    if (thinkSince !== undefined) thoughtMs += Math.max(0, now - thinkSince)
    thinkSince = undefined
  }
  const closeWriting = () => {
    if (writeSince !== undefined) writtenMs += Math.max(0, lastText - writeSince)
    writeSince = undefined
  }
  return {
    thinking(now: number) {
      closeWriting()
      thinking = true
      thinkSince ??= now
    },
    step(now: number) {
      closeThought(now)
      closeWriting()
    },
    text(now: number) {
      closeThought(now)
      wrote = true
      writeSince ??= now
      lastText = now
    },
    reset() {
      thinking = false
      thoughtMs = 0
      thinkSince = undefined
      wrote = false
      writtenMs = 0
      writeSince = undefined
      lastText = 0
    },
    // The steps as saved: the thought before the tools, the reply after. `engine` is the label both carry.
    steps(native: ReadonlyArray<Step>, engine: string, now: number): Step[] {
      closeThought(now)
      closeWriting()
      const timing = (tool: "thought" | "reply", title: string, ms: number): Step => ({ tool, args: "", status: "ok", result: "", title, detail: engine, ms })
      return [...(thinking ? [timing("thought", "Thought", thoughtMs)] : []), ...native, ...(wrote ? [timing("reply", "Replied", writtenMs)] : [])]
    }
  }
}
export const TEXT_BATCH = Duration.millis(100) // batched deltas

// The event that says how a turn ended.
export const TURN_END_EVENT = { completed: "turn-completed", failed: "turn-failed", interrupted: "interrupted" } as const
export const STEP_RESULT_CHARS = 4000 // of each step's output kept with the reply (its review after the turn)
type EventOf<T extends ChatEvent["_tag"]> = Extract<ChatEvent, { _tag: T }>
// The body is checked against its event; TS cannot see that the tag plus the rest of the event is the event (a generic
// Omit), hence the one plain cast (no `unknown`: a wrong shape still fails to compile).
export const ev = <T extends ChatEvent["_tag"]>(_tag: T, body: Omit<EventOf<T>, "_tag">): EventOf<T> => ({ _tag, ...body }) as EventOf<T>
