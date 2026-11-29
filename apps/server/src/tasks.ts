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

