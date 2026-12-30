// How a trace is laid out in time (rows/turns come ready from the server): round marks for the axis, and lines for steps
// that happen at once. Pure and without React.

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const STEPS = [100, 200, 500, SECOND, 2 * SECOND, 5 * SECOND, 10 * SECOND, 15 * SECOND, 30 * SECOND, MINUTE, 2 * MINUTE, 5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 6 * HOUR, 24 * HOUR]
const MARKS = 6

/** The marks of an axis `span` ms long: from 0, at round times, `MARKS` at most. */
export function marksOf(span: number): number[] {
  const step = STEPS.find((s) => span / s < MARKS) ?? Math.ceil(span / MARKS / HOUR) * HOUR
  return Array.from({ length: Math.floor(span / step) + 1 }, (_, i) => i * step)
}

/** The line each step goes on so none covers another, each taking the first that is free; a short one still needs `least` ms of room. */
export function linesOf(steps: readonly { startedAt: number; endedAt: number }[], least: number): number[] {
  const free: number[] = [] // when each line is free again
  return steps.map(({ startedAt, endedAt }) => {
    const found = free.findIndex((at) => at <= startedAt)
    const line = found < 0 ? free.length : found
    free[line] = Math.max(endedAt, startedAt + least)
    return line
  })
}

/** Where a stretch of time sits on the axis, as shares of it. */
export function placeOf({ from, to }: { from: number; to: number }, start: number, end: number): { left: number; width: number } {
  const span = Math.max(1, to - from)
  const left = Math.min(1, Math.max(0, (start - from) / span))
  return { left, width: Math.min(1 - left, Math.max(0, (end - start) / span)) }
}
