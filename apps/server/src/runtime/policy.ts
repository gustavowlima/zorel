// The runtime's pure parts: stored settings parsed, the runaway guard, the reply's timing and the constants turns run by.
import { type Agent, type FailoverTarget, type FailureReason, MAX_RUNNING_DEFAULT, type Step } from "@zorel/contracts"
import type { AgentOverride, ApprovalOutcome, ChatEvent } from "@zorel/contracts/events"
import { Cause, Duration, Effect } from "effect"
import { Busy, NotFound } from "../chat.ts"
import { type AgentBudget, BUDGET_PERIODS, type BudgetPeriod } from "./budget.ts"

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
// How many automatic turns (webhook, watch, schedule, day start; not "Run now", not a message or a hand-off) one
// agent's routines may start per rolling hour. Absent: the default; 0 = unlimited. Counted from the turns table, so a
// restart does not reset it.
export const MAX_AUTOMATIC_KEY = "maxAutomaticPerHour"
export const MAX_AUTOMATIC_DEFAULT = 30
export const AUTOMATIC_WINDOW_MS = 60 * 60_000
export const parseMaxAutomatic = (stored: string | undefined | null): number => {
  const n = stored === undefined || stored === null || stored === "" ? MAX_AUTOMATIC_DEFAULT : Number(stored)
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : MAX_AUTOMATIC_DEFAULT
}
// The reply a routine run gives when there is nothing to report (the prompt asks for it): such a run is quiet, its
// reply and prompt leave the chat, and nothing is announced.
export const NOTHING_TO_REPORT = "NOTHING_TO_REPORT"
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
// An agent's token budget, stored as JSON {tokens, period} under agentBudget:<agentId>. Unreadable or the wrong shape:
// none, logged. Absent is none too (unlimited); tokens 0 is unlimited as well (budget.ts isLimited).
export const agentBudgetKey = (agentId: string): string => `agentBudget:${agentId}`
const toBudget = (raw: unknown): AgentBudget | undefined => {
  const o = raw as { tokens?: unknown; period?: unknown } | null
  return typeof o?.tokens === "number" && Number.isFinite(o.tokens) && o.tokens >= 0 && (BUDGET_PERIODS as ReadonlyArray<unknown>).includes(o.period)
    ? { tokens: o.tokens, period: o.period as BudgetPeriod }
    : undefined
}
export const parseAgentBudget = (stored: string | undefined | null): AgentBudget | undefined => {
  if (!stored) return undefined
  let raw: unknown
  try {
    raw = JSON.parse(stored)
  } catch (e) {
    Effect.runSync(Effect.logWarning("the agent's token budget is unreadable; using none", { cause: String(e) }))
    return undefined
  }
  const budget = toBudget(raw)
  if (!budget) Effect.runSync(Effect.logWarning("the agent's token budget has the wrong shape; using none"))
  return budget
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
// Input tokens past which the next turn starts a fresh session from the summary. The default; the preference
// `sessionMaxContext` (server only, no Settings control: each key has its own route) overrides it, read once per turn.
export const SESSION_MAX_CONTEXT = 60_000
export const SESSION_MAX_CONTEXT_KEY = "sessionMaxContext"
export const SESSION_MAX_CONTEXT_RANGE = { min: 8_000, max: 400_000 }
// The stored value: absent or empty is the default; a number is clamped to the range (fractions floored); anything
// else is the default, with a warning, so a typo cannot disable the reset or make every turn start over.
export const parseSessionMaxContext = (stored: string | undefined | null): Effect.Effect<number> => {
  const text = (stored ?? "").trim()
  if (text === "") return Effect.succeed(SESSION_MAX_CONTEXT)
  const n = Number(text)
  if (!Number.isFinite(n)) return Effect.logWarning("the session context limit is not a number; using the default", { stored: text, default: SESSION_MAX_CONTEXT }).pipe(Effect.as(SESSION_MAX_CONTEXT))
  return Effect.succeed(Math.min(SESSION_MAX_CONTEXT_RANGE.max, Math.max(SESSION_MAX_CONTEXT_RANGE.min, Math.floor(n))))
}
export const MEMORY_NOTE_MAX = 2_000 // characters of memory changes carried as a note before the session starts over with them
const CALL_MAX = 3 // the same call this many times in a row, whatever its output: a loop
const ERROR_MAX = 3 // the same error signature this many times in a row, even from different calls
const ERRORS_MAX = 4 // this many failed steps in a row: stuck
const WINDOW = 8 // steps the A-B-A-B check looks back over

// A passing provider failure (the network dropped, a call timed out, a short rate limit) is tried again on the same route
// before the turn gives up, but only when no other route is left to move to and nothing was acted on. Not a limit, billing or
// sign-in problem, and not a stalled engine ("unavailable"): waiting does not fix those.
export const RETRY = { max: 2, baseMs: 1_000 } // mutable so tests need not wait
const RETRYABLE: ReadonlySet<FailureReason> = new Set(["network", "timeout", "rate_limit"])
export const worthRetrying = (reason: FailureReason): boolean => RETRYABLE.has(reason)
// A reply the connection cut off after it wrote or acted is finished by asking the same session to go on, once (spec 046).
// Only a network drop or a timeout qualifies: the other failures are not cured by asking again.
const CONTINUABLE: ReadonlySet<FailureReason> = new Set(["network", "timeout"])
export const worthContinuing = (reason: FailureReason): boolean => CONTINUABLE.has(reason)
// Crash resume (spec 047 item 1): a turn that was running when the server died goes back to the queue at most RESUME_MAX times.
export const RESUME_MAX = 2
// Kinds whose step may have changed something outside; one of them cut mid-flight (running or waiting) blocks the resume,
// because nothing says whether the call happened (an MCP tool has no read-only marker).
const SIDE_EFFECT_KINDS: ReadonlySet<string> = new Set(["edit", "run", "tool", "delegate"])
const OPEN_STATUSES: ReadonlySet<string> = new Set(["running", "waiting"])
type SavedStep = { readonly kind: string; readonly status: string; readonly tool: string | null; readonly title: string; readonly args: string; readonly output: string }
export const resumable = (resumes: number, saved: ReadonlyArray<Pick<SavedStep, "kind" | "status">>): boolean =>
  resumes < RESUME_MAX && !saved.some((s) => SIDE_EFFECT_KINDS.has(s.kind) && OPEN_STATUSES.has(s.status))
const RESUME_STEPS_MAX = 40
/** The message a resumed turn ends with: the server restarted, what already ran (with results) and what was already written. */
export const resumePrompt = (saved: ReadonlyArray<SavedStep>, partialText: string): string => {
  const done = saved.slice(-RESUME_STEPS_MAX)
  const lines = done.map((s) => `- ${s.tool ?? s.kind}: ${s.args || s.title} -> ${s.status}${s.output ? `: ${s.output.slice(0, 500)}` : ""}`)
  return [
    "The server restarted while you were answering the request above. Continue exactly where you stopped. Do not repeat finished work, and do not redo tool calls whose results you already have.",
    lines.length ? `Steps already finished:\n${lines.join("\n")}` : "",
    partialText ? `What you had already written (do not write it again):\n${partialText}` : ""
  ].filter(Boolean).join("\n\n")
}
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

// Runaway guard of one turn: it watches finished steps and says why to stop, if it should. Pure, no model call.
// A "call" is kind, title and detail; an "error signature" is the start of a failed step's output with digits, hex ids
// and paths normalised. A successful edit changes the files, so it clears every count (see below).
type GuardStep = { kind: string; title: string; detail?: string | undefined; status: string; output: string }
type GuardState = { calls: string[]; sameCall: number; errors: number; sameError: number; lastError: string }

const errorSignature = (output: string): string =>
  output
    .slice(0, 200)
    .replace(/(?:[\w.~-]*[\\/])+[\w.-]*/g, "<path>")
    .replace(/\b[0-9a-f]{8,}\b/gi, "<id>")
    .replace(/\d+/g, "<n>")
    .trim()

// First rule that fires wins; each one names its signal in the stop text.
const GUARD_RULES: ReadonlyArray<(s: GuardState, step: GuardStep) => string | undefined> = [
  (s, step) => (s.sameCall >= CALL_MAX ? `Stopped: the agent repeated "${step.title}" ${s.sameCall} times in a row (same call).` : undefined),
  (s) => (s.sameError >= ERROR_MAX ? `Stopped: the same error came back ${s.sameError} times in a row.` : undefined),
  (s) => (s.errors >= ERRORS_MAX ? `Stopped: ${s.errors} steps in a row failed.` : undefined),
  (s) => {
    const [a, b, c, d] = s.calls.slice(-4)
    return s.calls.length >= 4 && a === c && b === d && a !== b ? "Stopped: the agent keeps going back and forth between two steps (A-B-A-B)." : undefined
  },
]

export function runawayGuard() {
  const fresh = (): GuardState => ({ calls: [], sameCall: 0, errors: 0, sameError: 0, lastError: "" })
  const s = fresh()
  return (step: GuardStep): string | undefined => {
    // A successful edit (not a refused or failed one) changes the file, and its output is always the same "updated successfully": repeating it
    // is progress, not a loop (four edits to one file in a row stopped a real turn). It also resets every count.
    if (step.kind === "edit" && step.status === "ok") {
      Object.assign(s, fresh())
      return undefined
    }
    // The detail (the command) is part of the identity: two different commands can share one summary.
    const call = `${step.kind}\u0000${step.title}\u0000${step.detail ?? ""}`
    s.sameCall = call === s.calls.at(-1) ? s.sameCall + 1 : 1
    s.calls = [...s.calls, call].slice(-WINDOW)
    s.errors = step.status === "error" ? s.errors + 1 : 0
    const sig = step.status === "error" || step.status === "refused" ? errorSignature(step.output) : ""
    s.sameError = sig && sig === s.lastError ? s.sameError + 1 : sig ? 1 : 0
    s.lastError = sig
    for (const rule of GUARD_RULES) {
      const why = rule(s, step)
      if (why) return why
    }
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
