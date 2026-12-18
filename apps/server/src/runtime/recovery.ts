// How a turn recovers from a failure or a restart: retry on the same route, continue a cut reply, and resume after a crash.
import type { FailureReason } from "@zorel/contracts"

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
