import { createHash } from "node:crypto"

// Tasks (spec 027): the parts the server reads from a teammate's answer. Pure, so the rule is tested on its own.

export type TaskOutcome = "done" | "partial" | "blocked"

// The "Status: done | partial | blocked" line a task's answer keeps (the shape zorel_start_task asks for). Bold or
// capitalized labels are fine ("**Status:** done"); a line that says something else gives nothing (null).
const STATUS_LINE = /^[\s>#-]*\W{0,4}status\W{0,4}:\W*(done|partial|blocked)\b/im
export function reportOutcome(text: string): TaskOutcome | null {
  const m = STATUS_LINE.exec(text)
  return m ? (m[1]!.toLowerCase() as TaskOutcome) : null
}

// The answer's shape a task asks for, so its outcome can be read back (reportOutcome).
export const TASK_SHAPE = "Answer in this shape, short: Status: done | partial | blocked. Result: the result itself. Evidence: what you ran or read."

// A hand-off's title: the task's first line, cut at 80 characters (spec 027, "Hand-off").
export const TASK_TITLE_MAX = 80
export function taskTitle(task: string): string {
  const line = (task.split(/\r?\n/).find((l) => l.trim()) ?? "").replace(/\s+/g, " ").trim()
  return line.length <= TASK_TITLE_MAX ? line : `${line.slice(0, TASK_TITLE_MAX - 1)}…`
}

// The same work asked again: equal titles, ignoring case and extra spaces.
const normalizeWork = (title: string) => title.toLowerCase().replace(/\s+/g, " ").trim()
export const sameWork = (a: string, b: string) => normalizeWork(a) === normalizeWork(b)

// A hand-off by mention: its title is the words after the @handle, without the punctuation that joins them.
export function mentionTitle(after: string): string {
  return taskTitle(after.replace(/^[\s,:;.\-–—]+/, ""))
}


// ---------- reviews (spec 053) ----------
// A review is a task whose report ends in a verdict the server reads, never one an agent says about another. A report
// without a readable verdict is "no verdict" (it counts as not approved): the rule fails closed.
export type ReviewVerdict = "approved" | "changes_requested" | "blocked"

// "Verdict: approved | changes_requested | blocked", bold or capitalized labels fine. The last such line wins (a quoted
// earlier verdict in the findings can't override the closing one).
const VERDICT_LINE = /^[\s>#-]*\W{0,4}verdict\W{0,4}:\W*(approved|changes[_ ]requested|blocked)\b/gim
export function reviewVerdict(text: string): ReviewVerdict | null {
  let last: string | undefined
  for (const m of text.matchAll(VERDICT_LINE)) last = m[1]
  if (!last) return null
  const v = last.toLowerCase().replace(" ", "_")
  return v === "approved" || v === "blocked" ? v : "changes_requested"
}

export const REVIEW_SHAPE =
  "Answer in this shape, short: Verdict: approved | changes_requested | blocked. Findings: each problem, with where it is and why it matters (none if approved). Evidence: what you read or ran. " +
  "Approve only what you checked yourself; if you could not check it, say so and use blocked. You only review: do not edit, run or fix anything."

// Rounds of review one agent asks one reviewer for in a chat before the person is called in.
export const MAX_REVIEW_ROUNDS = 3
export const REVIEW_SUBJECT_MAX = 8000

// What was reviewed, by content: the same text hashes the same, so a verdict can be told from one on other work.
export const subjectHash = (subject: string) => createHash("sha256").update(subject.replace(/\s+/g, " ").trim(), "utf8").digest("hex")
