// Your day (GPUI zorel-model home/your_day.rs): the time zone, when the day starts and the quiet hours. The engine holds
// the profile; each change is the whole profile with one field changed.
import type { TimeProfile } from "./types.ts"

/** The quiet hours a switch on starts from when none are set (the web's defaults). */
export const QUIET_FROM = "21:00"
export const QUIET_TO = "07:00"

export type Change = { zone: string } | { dayStart: number | null } | { quiet: { from: string; to: string } | null }

interface TimeBody {
  timeZone: string
  quietHours: { from: string; to: string } | null
  dayStartSet: number | null
}

/** The profile as it is, with one change. */
export function saveBody(profile: TimeProfile, change: Change): TimeBody {
  const body: TimeBody = { timeZone: profile.timeZone, quietHours: profile.quietHours, dayStartSet: profile.dayStartSet }
  if ("zone" in change) body.timeZone = change.zone
  else if ("dayStart" in change) body.dayStartSet = change.dayStart
  else body.quietHours = change.quiet
  return body
}

/** Minutes after midnight from "HH:MM" (two digits each, 00:00 to 23:59), or null for anything else. */
export function parseHm(text: string): number | null {
  const m = /^(\d\d):(\d\d)$/.exec(text)
  if (!m) return null
  const [h, min] = [Number(m[1]), Number(m[2])]
  return h < 24 && min < 60 ? h * 60 + min : null
}

export const formatHm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`

interface ZoneOption {
  id: string
  label: string
  /** The words a search also matches: region and offset. */
  offset: string
}

const NOT_ZONES = new Set(["Factory", "localtime", "posixrules"])

/** The offset a zone has at `now`: "UTC-03:00", "UTC" alone for a zone the runtime cannot read. */
function zoneOffset(zone: string, now: Date): string {
  try {
    const part = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longOffset" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? ""
    return part === "GMT" || part === "" ? "UTC" : part.replace("GMT", "UTC")
  } catch {
    return "UTC"
  }
}

/** The IANA zones to offer, the person's own first when the runtime's list lacks it. Each: its city and its offset now. */
export function zones(current: string, now = new Date()): ZoneOption[] {
  const known = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? []
  const list = known.filter((z) => !NOT_ZONES.has(z))
  if (!list.includes(current)) list.unshift(current)
  return list.map((id) => {
    const offset = zoneOffset(id, now)
    const city = (id.split("/").at(-1) ?? id).replaceAll("_", " ")
    return { id, label: `${city} · ${id.replaceAll("_", " ")} · ${offset}`, offset }
  })
}
