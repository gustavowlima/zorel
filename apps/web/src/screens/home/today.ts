// What Home lays out by time, pure so it tests alone: today's timeline and the brief with its repeats folded into one line.
import { runBroke } from "../../shell/rules"
import type { Routine, RoutineRun } from "../../shell/types"

export interface Moment {
  key: string
  at: number
  title: string
  /** `meeting`: from the person's calendar; else a routine, past or planned. */
  kind: "meeting" | "routine"
  state: "done" | "failed" | "running" | "next"
  routineId?: string
  agentId?: string
  /** How many of today's runs of this routine failed. */
  failures?: number
  /** When the last run ended. */
  endedAt?: number
}

interface Week {
  runs: readonly Pick<RoutineRun, "routineId" | "state" | "summary" | "createdAt" | "startedAt" | "endedAt">[]
  planned: readonly { routineId: string; at: number }[]
}
type Item = { id: string; kind: string; title: string; start: number; dateRange?: unknown }

/** One line per routine for what already ran (its latest run speaks for it), one for its next run, and the calendar's
 * meetings and tasks with an hour. Sorted by time. A routine gone from the list is left out: it has no name to show. */
export function timelineOf(week: Week, routines: readonly Pick<Routine, "id" | "name" | "agentId">[], items: readonly Item[], from: number, to: number): Moment[] {
  const inDay = (at: number) => at >= from && at < to
  const out: Moment[] = []
  for (const routine of routines) {
    const about = { kind: "routine" as const, title: routine.name, routineId: routine.id, agentId: routine.agentId }
    const runs = week.runs
      .filter((r) => r.routineId === routine.id && inDay(r.startedAt ?? r.createdAt))
      .sort((a, b) => (a.startedAt ?? a.createdAt) - (b.startedAt ?? b.createdAt))
    const last = runs.at(-1)
    if (last) {
      const failures = runs.filter((r) => runBroke(r.summary)?.how === "failed").length
      const state = last.state !== "done" ? "running" : runBroke(last.summary) ? "failed" : "done"
      out.push({ ...about, key: `ran-${routine.id}`, at: last.startedAt ?? last.createdAt, state, failures, ...(last.endedAt !== null && { endedAt: last.endedAt }) })
    }
    const next = week.planned.filter((p) => p.routineId === routine.id && inDay(p.at)).sort((a, b) => a.at - b.at)[0]
    if (next) out.push({ ...about, key: `next-${routine.id}`, at: next.at, state: "next" })
  }
  for (const item of items) {
    // The agenda also lists routines (told above) and all-day entries, which have no place on a clock.
    if (item.kind === "routine" || item.dateRange || !inDay(item.start)) continue
    out.push({ key: item.id, kind: "meeting", title: item.title, at: item.start, state: "next" })
  }
  return out.sort((a, b) => a.at - b.at)
}

export interface Told<R> {
  /** The latest run of the group: the one the line opens. */
  run: R
  runs: R[]
}

/** The brief's runs with the same thing said by the same routine folded together, the order kept. */
export function foldRepeats<R extends Pick<RoutineRun, "routineId" | "summary" | "createdAt">>(runs: readonly R[]): Told<R>[] {
  const groups = new Map<string, Told<R>>()
  for (const run of runs) {
    const key = JSON.stringify([run.routineId, runBroke(run.summary)?.how ?? run.summary])
    const group = groups.get(key)
    if (!group) groups.set(key, { run, runs: [run] })
    else {
      group.runs.push(run)
      if (run.createdAt > group.run.createdAt) group.run = run
    }
  }
  return [...groups.values()]
}
