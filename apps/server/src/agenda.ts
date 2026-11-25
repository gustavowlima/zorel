// Spec 031: the person's agenda. Meetings are read and written through their own calendar connector sign-in (a
// connector whose tools include a list-events read), cached per person for 5 minutes; routines are added by the handler.
import type { AgendaItem, McpServer, MeetingPatch } from "@zorel/contracts"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import type { Hub, RemoteTool } from "./tools.ts"

export type CalendarHub = Pick<Hub, "tools" | "call">

type Tool = Pick<RemoteTool, "name" | "description" | "inputSchema">
export type CalendarTools = { list: Tool; create?: Tool | undefined; update?: Tool | undefined }

// A calendar connector is one with a list-events read ("list_events", "events.list", "calendar-list-events").
export function calendarTools(tools: ReadonlyArray<Tool>): CalendarTools | undefined {
  const by = (re: RegExp) => tools.find((t) => re.test(t.name)) ?? tools.find((t) => re.test(t.description))
  const list = by(/list[\s_.-]?(calendar[\s_.-]?)?events|events?[\s_.-]?list/i)
  return list && { list, create: by(/(create|insert|add)[\s_.-]?(calendar[\s_.-]?)?event|events?[\s_.-]?(create|insert)/i), update: by(/(update|patch|edit)[\s_.-]?(calendar[\s_.-]?)?event|events?[\s_.-]?(update|patch)/i) }
}

// ---------- arguments: the names the tool's schema uses, Google's when it says nothing ----------
const propsOf = (t: Tool) => ((t.inputSchema as { properties?: Record<string, { type?: unknown; items?: { type?: unknown } }> }).properties ?? {})
const pick = (props: Record<string, unknown>, names: ReadonlyArray<string>) => names.find((n) => n in props)
const iso = (ms: number) => new Date(ms).toISOString()
export const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
const calendarArg = (props: Record<string, unknown>) => {
  const k = pick(props, ["calendarId", "calendar_id"])
  return k ? { [k]: "primary" } : {}
}
// A calendar that asks for the time zone (Notion Calendar requires it) gets this computer's IANA zone.
const zoneArg = (props: Record<string, unknown>) => {
  const k = pick(props, ["timeZone", "timezone", "time_zone"])
  return k ? { [k]: zone() } : {}
}

export function listArgs(t: Tool, from: number, to: number): Record<string, unknown> {
  const p = propsOf(t)
  return {
    ...calendarArg(p),
    ...zoneArg(p),
    [pick(p, ["timeMin", "startTime"]) ?? "timeMin"]: iso(from),
    [pick(p, ["timeMax", "endTime"]) ?? "timeMax"]: iso(to)
  }
}

export function meetingArgs(t: Tool, m: MeetingPatch, eventId?: string): Record<string, unknown> {
  const p = propsOf(t)
  const out: Record<string, unknown> = { ...calendarArg(p), ...zoneArg(p) }
  if (eventId !== undefined) out[pick(p, ["eventId", "id"]) ?? "eventId"] = eventId
  const time = (names: ReadonlyArray<string>, ms: number) => {
    const k = pick(p, names) ?? names[0]!
    out[k] = p[k]?.type === "object" ? { dateTime: iso(ms) } : iso(ms)
  }
  if (m.title !== undefined) out[pick(p, ["summary", "title"]) ?? "summary"] = m.title
  if (m.start !== undefined) time(["start", "startTime"], m.start)
  if (m.end !== undefined) time(["end", "endTime"], m.end)
  if (m.people !== undefined) {
    const k = pick(p, ["attendees", "guests"]) ?? "attendees"
    out[k] = p[k]?.items?.type === "string" ? m.people : m.people.map((email) => ({ email }))
  }
  if (m.link !== undefined) {
    const k = pick(p, ["location", "link"])
    if (k) out[k] = m.link
  }
  return out
}

// ---------- results ----------
const textOf = (r: CallToolResult) => (r.content ?? []).map((c) => (c.type === "text" ? c.text : "")).join("\n")
const jsonOf = (r: CallToolResult): unknown => {
  if (r.structuredContent) return r.structuredContent
  try {
    return JSON.parse(textOf(r))
  } catch {
    return undefined
  }
}
type Raw = Record<string, unknown>
const isObj = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v)
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined)
const timeOf = (v: unknown): number | undefined => {
  const s = isObj(v) ? (str(v.dateTime) ?? str(v.date)) : typeof v === "number" ? v : str(v)
  const ms = typeof s === "number" ? s : s ? Date.parse(s) : NaN
  return Number.isFinite(ms) ? ms : undefined
}

export function toItem(e: unknown): AgendaItem | undefined {
  if (!isObj(e)) return undefined
  const id = str(e.id) ?? str(e.eventId)
  const start = timeOf(e.start ?? e.startTime)
  if (!id || start === undefined) return undefined
  const entry = isObj(e.conferenceData) && Array.isArray(e.conferenceData.entryPoints) ? e.conferenceData.entryPoints.find((p) => isObj(p) && p.entryPointType === "video") : undefined
  const location = str(e.location)
  const link = str(e.hangoutLink) ?? (isObj(entry) ? str(entry.uri) : undefined) ?? str(e.meetLink) ?? str(e.link) ?? (location?.startsWith("https://") ? location : undefined)
  const people = Array.isArray(e.attendees)
    ? e.attendees.flatMap((a) => {
        const email = isObj(a) ? str(a.email) : str(a)
        if (!email) return []
        const name = isObj(a) ? str(a.displayName) : undefined
        const answer = isObj(a) ? str(a.responseStatus) : undefined
        return [{ email, ...(name && { name }), ...(answer && { answer }) }]
      })
    : undefined
  return {
    id,
    kind: "meeting",
    title: str(e.summary) ?? str(e.title) ?? "",
    start,
    end: timeOf(e.end ?? e.endTime) ?? start + 30 * 60_000,
    ...(link && { link }),
    ...(people && { people })
  }
}

export function eventsOf(r: CallToolResult): AgendaItem[] {
  const j = jsonOf(r)
  const list = Array.isArray(j) ? j : isObj(j) ? [j.events, j.items, j.data].find(Array.isArray) : undefined
  return (list ?? []).flatMap((e) => toItem(e) ?? [])
}

const failure = (r: CallToolResult) => (r.isError ? textOf(r).slice(0, 300) || "the calendar failed" : undefined)
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)

// ---------- the reader ----------
export type AgendaAccount = { connector: string; email: string | null; error?: string }
export type Signed = { readonly server: McpServer; readonly email: string | null }

// Spec 032: Zorel's own Google sign-in (google.ts), preferred over calendar connectors when the person connected it.
export type GoogleSource = {
  readonly status: (personId: string) => { connected: boolean; email: string | null }
  readonly list: (personId: string, from: number, to: number) => Promise<AgendaItem[]>
  readonly write: (personId: string, m: MeetingPatch, eventId?: string) => Promise<AgendaItem>
}
export const GOOGLE_CONNECTOR = "Google Agenda"

export function agendaReader(hub: CalendarHub, ttlMs = 5 * 60_000, now = Date.now, google?: GoogleSource) {
  const cache = new Map<string, { at: number; value: { account: AgendaAccount | null; items: AgendaItem[] } }>()
  const googleOf = (personId: string) => {
    const s = google?.status(personId)
    return s?.connected ? { connector: GOOGLE_CONNECTOR, email: s.email } : undefined
  }

  // The person's first signed-in connector with a calendar read; the last listing failure when none answered.
  async function find(signed: ReadonlyArray<Signed>, personId: string) {
    let failed: { account: AgendaAccount } | undefined
    for (const s of signed) {
      try {
        const tools = calendarTools(await hub.tools(s.server, personId))
        if (tools) return { s, tools }
      } catch (e) {
        failed = { account: { connector: s.server.name, email: s.email, error: messageOf(e) } }
      }
    }
    return failed
  }

  async function meetings(signed: ReadonlyArray<Signed>, personId: string, from: number, to: number) {
    const g = googleOf(personId)
    const key = `${personId}\n${from}\n${to}\n${g ? "google" : signed.map((s) => s.server.id).join(",")}` // a new sign-in reads again
    const hit = cache.get(key)
    if (hit && now() - hit.at < ttlMs) return hit.value
    let value: { account: AgendaAccount | null; items: AgendaItem[] }
    if (g) {
      try {
        value = { account: g, items: (await google!.list(personId, from, to)).filter((i) => i.end > from && i.start < to) }
      } catch (e) {
        value = { account: { ...g, error: messageOf(e) }, items: [] }
      }
    } else {
      const found = await find(signed, personId)
      if (!found) value = { account: null, items: [] }
      else if (!("tools" in found)) value = { account: found.account, items: [] }
      else {
        const account: AgendaAccount = { connector: found.s.server.name, email: found.s.email }
        try {
          const r = await hub.call(found.s.server, found.tools.list.name, listArgs(found.tools.list, from, to), personId)
          const error = failure(r)
          value = error ? { account: { ...account, error }, items: [] } : { account, items: eventsOf(r).filter((i) => i.end > from && i.start < to) }
        } catch (e) {
          value = { account: { ...account, error: messageOf(e) }, items: [] }
        }
      }
    }
    for (const [k, v] of cache) if (now() - v.at >= ttlMs) cache.delete(k)
    cache.set(key, { at: now(), value })
    return value
  }

  // A write through the connector's create or update tool. Throws the calendar's own message when it fails.
  async function write(signed: ReadonlyArray<Signed>, personId: string, m: MeetingPatch, eventId?: string): Promise<AgendaItem> {
    if (googleOf(personId)) {
      const item = await google!.write(personId, m, eventId)
      forget(personId)
      return item
    }
    const found = await find(signed, personId)
    if (!found || !("tools" in found)) throw new Error(found?.account.error ?? "no calendar account")
    const tool = eventId === undefined ? found.tools.create : found.tools.update
    if (!tool) throw new Error("this calendar can't do that")
    const r = await hub.call(found.s.server, tool.name, meetingArgs(tool, m, eventId), personId)
    const error = failure(r)
    if (error) throw new Error(error)
    forget(personId)
    const j = jsonOf(r)
    return toItem(isObj(j) && isObj(j.event) ? j.event : j) ?? { id: eventId ?? "", kind: "meeting", title: m.title ?? "", start: m.start ?? 0, end: m.end ?? 0, ...(m.link && { link: m.link }), ...(m.people && { people: m.people.map((email) => ({ email })) }) }
  }

  // A person's cached reads, dropped on a write, a connect or a disconnect.
  function forget(personId: string) {
    for (const k of cache.keys()) if (k.startsWith(`${personId}\n`)) cache.delete(k)
  }

  return { meetings, write, forget }
}

// One reader per Google instance (one per secret store), so the agenda routes and the suggestions runner share its cache.
const readers = new WeakMap<GoogleSource, ReturnType<typeof agendaReader>>()
export const readerFor = (hub: CalendarHub, google: GoogleSource) => {
  const kept = readers.get(google)
  if (kept) return kept
  const r = agendaReader(hub, undefined, undefined, google)
  readers.set(google, r)
  return r
}
