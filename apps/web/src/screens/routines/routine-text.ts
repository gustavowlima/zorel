// How a routine reads in a line (apps/desktop routines/sheet.rs when_of, mod.rs last_of).
import { formatAge, formatTime, t } from "@zorel/i18n"
import { tk } from "./i18n"
import type { Routine, Server } from "./data"

/** When a routine runs, in a few words: off, when the day starts, what it watches, its next time, or on demand. */
export function whenOf(r: Routine, now: number, servers: readonly Server[]): string {
  if (!r.enabled) return t("routines.off")
  if (r.onDayStart) return t("routines.dayStart")
  if (r.watch) return t("routines.watching", { server: servers.find((s) => s.id === r.watch!.serverId)?.name ?? "?", tool: r.watch.tool })
  return r.nextRunAt === null ? t("routines.onDemand") : t("routines.next", { when: formatTime(r.nextRunAt, now) })
}

/** The last run, as the row's hint says it. */
export function lastOf(r: Routine, now: number): string | undefined {
  if (r.lastRunAt === null) return undefined
  const key = r.lastStatus === "skipped" || r.lastStatus === "failed" ? r.lastStatus : "started"
  return tk(`routines.last.${key}`, { age: formatAge(r.lastRunAt, now) })
}

/** A routine's call address: the engine's base and the routine's webhook token. */
export const hookOf = (base: string, token: string): string => `${base}/api/hooks/${token}`
