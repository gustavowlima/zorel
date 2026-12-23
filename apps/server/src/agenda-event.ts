// A calendar's event as the agenda shows it, whichever calendar it came from (a connector's answer, Google's API).
import type { AgendaItem } from "@zorel/contracts"

/** This computer's time zone. */
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

type Raw = Record<string, unknown>
export const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined)
const timeOf = (v: unknown): number | undefined => {
  const s = isObj(v) ? (str(v.dateTime) ?? str(v.date)) : typeof v === "number" ? v : str(v)
  const ms = typeof s === "number" ? s : s ? Date.parse(s) : NaN
  return Number.isFinite(ms) ? ms : undefined
}

export const dateOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const dateOnly = (value: unknown) => isObj(value) && typeof value.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.date) && Number.isFinite(Date.parse(value.date)) ? value.date : undefined

export function toItem(e: unknown): AgendaItem | undefined {
  if (!isObj(e)) return undefined
  const id = str(e.id) ?? str(e.eventId)
  const start = timeOf(e.start ?? e.startTime)
  if (!id || start === undefined) return undefined
  const conference = isObj(e.conferenceData) ? e.conferenceData : undefined
  const entry = Array.isArray(conference?.entryPoints) ? conference.entryPoints.find((p) => isObj(p) && p.entryPointType === "video") : undefined
  const request = isObj(conference?.createRequest) ? conference.createRequest : undefined
  const meetPending = isObj(request?.status) && request.status.statusCode === "pending"
  const extended = isObj(e.extendedProperties) && isObj(e.extendedProperties.private) ? e.extendedProperties.private : undefined
  const manual = str(extended?.zorelMeetingLink)
  const location = str(e.location)
  const description = str(e.description)
  // Older Zorel clients stored the link in location. Explicit locations from the current form stay separate.
  const legacy = !manual && extended?.zorelPhysicalLocation !== "1" && location?.startsWith("https://") ? location : undefined
  const link = str(e.hangoutLink) ?? (isObj(entry) ? str(entry.uri) : undefined) ?? str(e.meetLink) ?? str(e.link) ?? manual ?? legacy
  const people = Array.isArray(e.attendees)
    ? e.attendees.flatMap((a) => {
        const email = isObj(a) ? str(a.email) : str(a)
        if (!email) return []
        const name = isObj(a) ? str(a.displayName) : undefined
        const answer = isObj(a) ? str(a.responseStatus) : undefined
        return [{ email, ...(name && { name }), ...(answer && { answer }) }]
      })
    : undefined
  const firstDay = dateOnly(e.start)
  const lastDay = dateOnly(e.end)
  return {
    id,
    kind: "meeting",
    title: str(e.summary) ?? str(e.title) ?? "",
    start,
    end: timeOf(e.end ?? e.endTime) ?? start + 30 * 60_000,
    ...(firstDay && lastDay && { dateRange: { start: firstDay, end: lastDay }, readOnly: true }),
    ...(link && { link }),
    ...(location && location !== legacy && { location }),
    ...(description && { description }),
    ...(meetPending && { meetPending }),
    ...((typeof e.recurringEventId === "string" || (Array.isArray(e.recurrence) && e.recurrence.length > 0)) && { recurring: true }),
    ...(e.locked === true && { readOnly: true }),
    ...(people && { people })
  }
}
