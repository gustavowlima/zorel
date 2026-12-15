// The Routines week's and schedule's rules (crates/zorel-model routines/week.rs): a weekly schedule as a cron pattern and
// back, a coming run dragged to another day or time (the routine's schedule moves with it), where a drop lands, the
// week's counts, what became of a run's telling, and whether a once time is already gone.

/** Minutes a drag moves by. */
const SNAP = 15
/** The latest minute a drag lands on: 23:59. */
const LAST_MINUTE = 24 * 60 - 1

const digits = (s: string, max = 2): boolean => s.length > 0 && s.length <= max && /^\d+$/.test(s)

/** A weekly schedule a person reads at a glance: "0 9 * * 1-5" → days 1..5 at 09:00. null for anything else. */
export function weekly(cron: string): { days: number[]; h: number; m: number } | null {
  const parts = cron.trim().split(/\s+/)
  if (parts.length !== 5 || parts[2] !== "*" || parts[3] !== "*") return null
  const [mm, hh, , , daysPart] = parts as [string, string, string, string, string]
  if (!/^\d+$/.test(mm) || !/^\d+$/.test(hh)) return null
  const m = Number(mm)
  const h = Number(hh)
  if (m >= 60 || h >= 24) return null
  const out: number[] = []
  for (const part of daysPart.split(",")) {
    if (part === "*") {
      out.push(0, 1, 2, 3, 4, 5, 6)
      continue
    }
    const range = part.split("-")
    if (range.length === 2) {
      if (!digits(range[0]!, 9) || !digits(range[1]!, 9)) return null
      for (let d = Number(range[0]); d <= Number(range[1]); d++) out.push(d)
    } else if (range.length === 1 && digits(part, 9)) out.push(Number(part))
    else return null
  }
  const days = [...new Set(out.map((d) => d % 7))].sort((a, b) => a - b)
  return { days, h, m }
}

/** The cron of a time on some days (cron counts Sunday as 0; every day is "*"). */
export function weeklyCron(days: readonly number[], h: number, m: number): string {
  return `${m} ${h} * * ${days.length === 7 ? "*" : days.join(",")}`
}

// One weekday as cron counts it (0 to 7, where 7 is Sunday too).
const dayDigit = (s: string) => /^[0-7]$/.test(s)
// Days joined by "," or "-" (ranges), each a weekday as cron counts it: "1-5", "1,3", "0,6".
const dayList = (s: string) => s.length % 2 === 1 && [...s].every((c, i) => (i % 2 === 0 ? /[0-7]/.test(c) : c === "-" || c === ","))

/**
 * A coming run dragged to another day and time: the routine's schedule moves with it. A time on one weekday takes the
 * drop's weekday; a time on a set of days ("*", "1-5", "1,3") keeps its days and only the time moves. Anything else
 * (every hour, a day of the month, a step) doesn't move: null.
 */
export function moveCron(cron: string, weekday: number, minutes: number): string | null {
  const f = cron.trim().split(/\s+/)
  if (f.length !== 5 || f[2] !== "*" || f[3] !== "*") return null
  const [m, h, , , days] = f as [string, string, string, string, string]
  if (!digits(m) || !digits(h)) return null
  let moved: string
  if (days === "*") moved = "*"
  else if (dayDigit(days)) moved = String(weekday % 7)
  else if (dayList(days)) moved = days
  else return null
  return `${minutes % 60} ${Math.floor(minutes / 60)} * * ${moved}`
}

// Halves round up, as the web's Math.round does.
const round = (x: number) => Math.floor(x + 0.5)
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/**
 * Where a drag lands: whole days sideways, kept inside the week (Monday 0 to Sunday 6), and SNAP minutes up or down,
 * kept inside the shown hours. The distances are what the drag moved (in days and in minutes).
 */
export function landing(day: number, minutes: number, dxDays: number, dyMinutes: number): [number, number] {
  return [clamp(day + round(dxDays), 0, 6), clamp(minutes + round(dyMinutes / SNAP) * SNAP, 0, LAST_MINUTE)]
}

export interface RunLike {
  state: "queued" | "running" | "done"
  outcome: "nothing" | "quiet" | "something" | "needs" | null
  deliveredAt: number | null
  readAt: number | null
  deliveryNote: string | null
  held: boolean
}

/** The week's counts above the grid: runs that finished, those told, and those that need the person and are unread. */
export function weekCounts(runs: readonly RunLike[]): { done: number; told: number; needs: number } {
  const counts = { done: 0, told: 0, needs: 0 }
  for (const run of runs) {
    if (run.state !== "done") continue
    counts.done += 1
    if (run.deliveredAt !== null) counts.told += 1
    if (run.outcome === "needs" && run.readAt === null) counts.needs += 1
  }
  return counts
}

/** What became of the telling of a run: refused by the destination, a note, held for the brief, told, or nothing. */
type Told = { kind: "refused" } | { kind: "note"; note: string } | { kind: "held" } | { kind: "told" } | { kind: "nothing" }

export function toldOf(run: Pick<RunLike, "deliveryNote" | "held" | "deliveredAt">): Told {
  if (run.deliveryNote === "refused") return { kind: "refused" }
  if (run.deliveryNote) return { kind: "note", note: run.deliveryNote }
  if (run.held) return { kind: "held" }
  if (run.deliveredAt !== null) return { kind: "told" }
  return { kind: "nothing" }
}

/** Whether a once time, on a local date ("YYYY-MM-DD") and a clock time ("HH:MM"), is gone at `now`. One that doesn't read is not gone. */
export function oncePassed(date: string, time: string, now: number): boolean {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  const t = /^(\d{2}):(\d{2})$/.exec(time)
  if (!d || !t) return false
  const at = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]))
  // A date the calendar rolled over (2026-02-31) does not read.
  if (at.getMonth() !== Number(d[2]) - 1 || Number.isNaN(at.getTime())) return false
  return at.getTime() <= now
}

/** Each block gets the first free lane and the shared lane count of its overlap group, in input order. */
export function lanes(spans: ReadonlyArray<readonly [number, number]>): { lane: number; laneCount: number }[] {
  const order = spans.map((_, i) => i).sort((a, b) => spans[a]![0] - spans[b]![0])
  const out = spans.map(() => ({ lane: 0, laneCount: 1 }))
  let group: number[] = []
  let laneEnds: number[] = []
  let groupEnd = -Infinity
  const finishGroup = () => {
    for (const i of group) out[i]!.laneCount = laneEnds.length
  }

  for (const i of order) {
    const [start, end] = spans[i]!
    if (start >= groupEnd) {
      finishGroup()
      group = []
      laneEnds = []
      groupEnd = -Infinity
    }
    const free = laneEnds.findIndex((until) => until <= start)
    const lane = free === -1 ? laneEnds.length : free
    laneEnds[lane] = end
    out[i]!.lane = lane
    group.push(i)
    groupEnd = Math.max(groupEnd, end)
  }
  finishGroup()
  return out
}
