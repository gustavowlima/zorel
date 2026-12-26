// How a turn recovers from a failure or a restart: retry on the same route, continue a cut reply, and resume after a crash.
import type { FailureReason } from "@zorel/contracts"
import { STEP_CUT } from "@zorel/contracts/steps"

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
export const CONTINUE_PROMPT = "The reply was cut off by a connection error. Continue exactly where it stopped. Do not repeat work that is already finished, and do not redo tool calls whose results you already have."
/** The wait before retry number `n` (0 first): doubles each time, plus up to half again at random so turns do not retry in step. */
export const retryDelayMs = (n: number, random: number = Math.random()): number => Math.round(RETRY.baseMs * 2 ** n * (1 + random / 2))

// Crash resume (spec 047 item 1): a turn that was running when the server died goes back to the queue at most RESUME_MAX times.
export const RESUME_MAX = 2
// Kinds whose step may have changed something outside; one of them cut mid-flight (running or waiting) blocks the resume,
// because nothing says whether the call happened (an MCP tool has no read-only marker).
const SIDE_EFFECT_KINDS: ReadonlySet<string> = new Set(["edit", "run", "tool", "delegate"])
const OPEN_STATUSES: ReadonlySet<string> = new Set(["running", "waiting"])
type SavedStep = { readonly kind: string; readonly status: string; readonly tool: string | null; readonly title: string; readonly args: string; readonly output: string }
export const resumable = (resumes: number, saved: ReadonlyArray<Pick<SavedStep, "kind" | "status">>): boolean =>
  resumes < RESUME_MAX && !saved.some((s) => SIDE_EFFECT_KINDS.has(s.kind) && OPEN_STATUSES.has(s.status))
/** Of a turn the pause cut, the open steps that may have happened: kept as cut, so the agent checks before doing them again. The others (reads) are redone. */
export const cutMidway = <S extends Pick<SavedStep, "kind" | "status">>(saved: ReadonlyArray<S>): S[] => saved.filter((s) => SIDE_EFFECT_KINDS.has(s.kind) && OPEN_STATUSES.has(s.status))
export const CUT_MIDWAY = `${STEP_CUT} It may or may not have taken effect.`
/** What goes between a cut reply's text and the words it goes on with: a new sentence starts its own paragraph; the rest of one just follows. */
export const seam = (before: string, next: string): string => (before && !before.endsWith("\n") && /^[\p{Lu}\d#*>`-]/u.test(next) ? "\n\n" : "")
const RESUME_STEPS_MAX = 40
/** The message a resumed turn ends with: it was cut, what already ran (with results) and what was already written. */
export const resumePrompt = (saved: ReadonlyArray<SavedStep>, partialText: string): string => {
  const done = saved.slice(-RESUME_STEPS_MAX)
  const lines = done.map((s) => `- ${s.tool ?? s.kind}: ${s.args || s.title} -> ${s.status}${s.output ? `: ${s.output.slice(0, 500)}` : ""}`)
  return [
    "You were cut off while answering the request above: the person paused Zorel, or the server restarted. That is over. Nobody cancelled the work: go on now from exactly where you stopped, until the request is done, without asking whether to continue. Do not repeat finished work, and do not redo tool calls whose results you already have. If a step below was stopped midway, check whether it took effect, then do what is left of it.",
    lines.length ? `Steps already finished:\n${lines.join("\n")}` : "",
    partialText ? `What you had already written (do not write it again):\n${partialText}` : ""
  ].filter(Boolean).join("\n\n")
}
