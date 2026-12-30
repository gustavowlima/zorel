// How a routine reads in a line (apps/desktop routines/sheet.rs when_of, mod.rs last_of).
import { formatAge, formatTime, t } from "@zorel/i18n"
import { runBroke } from "../../shell/rules"
import { tk } from "./i18n"
import type { Routine, Server } from "./data"

/** When a routine runs, in a few words: off, when the day starts, what it watches, its next time, or on demand. */
export function whenOf(r: Routine, now: number, servers: readonly Server[]): string {
  if (!r.enabled) return t("routines.off")
  if (r.onDayStart) return t("routines.dayStart")
  if (r.watch) return t("routines.watching", { server: servers.find((s) => s.id === r.watch!.serverId)?.name ?? "?", tool: r.watch.tool })
  return r.nextRunAt === null ? t("routines.onDemand") : t("routines.next", { when: formatTime(r.nextRunAt, now) })
}

/** The last run's age and fate, in a few words. */
export function lastOf(r: Routine, now: number): string | undefined {
  if (r.lastRunAt === null) return undefined
  const key = r.lastStatus === "skipped" || r.lastStatus === "failed" ? r.lastStatus : "started"
  return tk(`routines.last.${key}`, { age: formatAge(r.lastRunAt, now) })
}

/** A routine's call address: the engine's base and the routine's webhook token. */
export const hookOf = (base: string, token: string): string => `${base}/api/hooks/${token}`

/** What a routine's latest runs say: the newest one, and how many in a row broke the same way (0 when it didn't break). */
export function resultOf<R extends { createdAt: number; summary: string; outcome: string | null }>(runs: readonly R[]): { run: R; times: number } | undefined {
  const done = runs.filter((r) => r.outcome !== null).sort((a, b) => b.createdAt - a.createdAt)
  const run = done[0]
  if (!run) return undefined
  if (!runBroke(run.summary)) return { run, times: 0 }
  const other = done.findIndex((r) => r.summary !== run.summary)
  return { run, times: other === -1 ? done.length : other }
}
