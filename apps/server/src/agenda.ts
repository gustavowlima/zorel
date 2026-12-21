// Spec 031: the person's agenda. Meetings are read and written through their own calendar connector sign-in (a
// connector whose tools include a list-events read), cached per person for 5 minutes; routines are added by the handler.
import type { Agenda as AgendaData, AgendaItem, McpServer, MeetingPatch, NewMeeting } from "@zorel/contracts"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import { Cache, Context, Data, Effect, Layer, Result } from "effect"
import { FetchHttpClient } from "effect/http"
import { agendaChanged } from "./changes"
import { CloudBroker } from "./cloud"
import { liveAgenda } from "./agenda-live"
import { isObj, toItem, zone } from "./agenda-event"
import { Store } from "./db"
import { CalendarFailed, GoogleCalendar } from "./google"
import { accountOf, isSignedIn } from "./oauth"
import { Secrets } from "./secrets"
import { type ConnectorFailed, type Hub, type RemoteTool, Tools } from "./tools"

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
    const k = pick(p, ["link", "location"])
    if (k) out[k] = m.link
  }
  if (m.location !== undefined && p.location && (!m.link || p.link)) out.location = m.location
  if (m.description !== undefined && p.description) out.description = m.description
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
export function eventsOf(r: CallToolResult): AgendaItem[] {
  const j = jsonOf(r)
  const list = Array.isArray(j) ? j : isObj(j) ? [j.events, j.items, j.data].find(Array.isArray) : undefined
  return (list ?? []).flatMap((e) => toItem(e) ?? [])
}

const failure = (r: CallToolResult) => (r.isError ? textOf(r).slice(0, 300) || "the calendar failed" : undefined)
const asFailure = (e: ConnectorFailed) => new CalendarFailed({ message: e.message.slice(0, 300) })

// ---------- the reader ----------
export type AgendaAccount = NonNullable<AgendaData["account"]>
export type Signed = { readonly server: McpServer; readonly email: string | null }
export const GOOGLE_CONNECTOR = "Google Agenda"

// One person's window, as it is remembered: a new sign-in (another `source`) reads again.
class Window extends Data.Class<{ readonly personId: string; readonly from: number; readonly to: number; readonly source: string }> {}
type Meetings = { readonly account: AgendaAccount | null; readonly items: AgendaItem[] }

/**
 * A person's meetings, read from their own Google sign-in (spec 032) when there is one, else from their first signed-in
 * calendar connector. `signedOf`: the connectors a person is signed in to.
 */
export const makeAgenda = (hub: CalendarHub, google: Pick<typeof GoogleCalendar.Service, "status" | "listWindow" | "write">, signedOf: (personId: string) => Effect.Effect<ReadonlyArray<Signed>>, watch?: (personId: string, paths: readonly string[]) => Effect.Effect<void>) =>
  Effect.gen(function* () {
    const googleOf = (personId: string) => {
      const s = google.status(personId)
      return s.connected ? { connector: GOOGLE_CONNECTOR, email: s.email } : undefined
    }

    // The person's first signed-in connector with a calendar read; the last listing failure when none answered.
    const find = Effect.fnUntraced(function* (personId: string) {
      let refused: { account: AgendaAccount } | undefined
      for (const s of yield* signedOf(personId)) {
        const listed = yield* Effect.result(Effect.mapError(hub.tools(s.server, personId), asFailure))
        if (Result.isFailure(listed)) {
          refused = { account: { connector: s.server.name, email: s.email, error: listed.failure.message } }
          continue
        }
        const tools = calendarTools(listed.success)
        if (tools) return { s, tools }
      }
      return refused
    })
    // A connector's answer, its own complaint as the failure.
    const call = (s: Signed, tool: string, args: Record<string, unknown>, personId: string) =>
      hub.call(s.server, tool, args, personId).pipe(
        Effect.mapError(asFailure),
        Effect.flatMap((r) => {
          const error = failure(r)
          return error ? Effect.fail(new CalendarFailed({ message: error })) : Effect.succeed(r)
        })
      )

    const look = Effect.fn("agenda.read")(function* ({ personId, from, to }: Window): Effect.fn.Return<Meetings> {
      const within = (items: ReadonlyArray<AgendaItem>) => items.filter((i) => i.dateRange ? i.end > from - 86_400_000 && i.start < to + 86_400_000 : i.end > from && i.start < to)
      // What went wrong is part of what the agenda shows: the account, with why it has nothing.
      const shown = (account: AgendaAccount, items: Effect.Effect<ReadonlyArray<AgendaItem>, CalendarFailed>) =>
        Effect.match(items, { onSuccess: (all): Meetings => ({ account, items: within(all) }), onFailure: (e): Meetings => ({ account: { ...account, error: e.message.slice(0, 300) }, items: [] }) })
      const own = googleOf(personId)
      if (own) return yield* Effect.match(google.listWindow(personId, from, to).pipe(Effect.tap(({ watchPaths }) => watch?.(personId, watchPaths) ?? Effect.void)), {
        onSuccess: ({ items, primaryOnly, secondaryFailed, calendars, tasks, tasksFailure }): Meetings => ({ account: { ...own, ...(calendars.length > 0 && { calendars }), ...(primaryOnly && { primaryOnly }), ...(secondaryFailed && { secondaryFailed }), tasks, ...(tasksFailure && { tasksFailure }) }, items: within(items) }),
        onFailure: (error): Meetings => ({ account: { ...own, error: error.message.slice(0, 300) }, items: [] })
      })
      const found = yield* find(personId)
      if (!found) return { account: null, items: [] }
      if (!("tools" in found)) return { account: found.account, items: [] }
      return yield* shown({ connector: found.s.server.name, email: found.s.email }, Effect.map(call(found.s, found.tools.list.name, listArgs(found.tools.list, from, to), personId), eventsOf))
    })
    const cache = yield* Cache.makeWith(look, { capacity: 500, timeToLive: (_result, window) => window.source === "google" ? "55 seconds" : "5 minutes" })

    const meetings = (personId: string, from: number, to: number) =>
      Effect.flatMap(signedOf(personId), (signed) => Cache.get(cache, new Window({ personId, from, to, source: googleOf(personId) ? "google" : signed.map((s) => s.server.id).join(",") })))

    /** A person's remembered reads, dropped on a write, a connect or a disconnect. */
    const forget = (personId: string) => Effect.flatMap(Cache.keys(cache), (keys) => Effect.forEach([...keys].filter((k) => k.personId === personId), (k) => Cache.invalidate(cache, k), { discard: true }))

    const refresh = (personId: string) => Effect.andThen(forget(personId), agendaChanged(personId))

    /** Through Google, or the connector's create or update tool. Fails with the calendar's own message. */
    const write = Effect.fn("agenda.write")(function* (personId: string, m: MeetingPatch & Partial<NewMeeting>, eventId?: string) {
      if (googleOf(personId)) return yield* Effect.tap(google.write(personId, m, eventId), refresh(personId))
      if (m.repeat || m.dateRange || m.timeZone || m.generateMeet) return yield* new CalendarFailed({ message: "These scheduling options require a Google Calendar connection." })
      const found = yield* find(personId)
      if (!found || !("tools" in found)) return yield* new CalendarFailed({ message: found?.account.error ?? "no calendar account" })
      const tool = eventId === undefined ? found.tools.create : found.tools.update
      if (!tool) return yield* new CalendarFailed({ message: "this calendar can't do that" })
      const r = yield* call(found.s, tool.name, meetingArgs(tool, m, eventId), personId)
      yield* refresh(personId)
      const j = jsonOf(r)
      return toItem(isObj(j) && isObj(j.event) ? j.event : j) ?? ({ id: eventId ?? "", kind: "meeting", title: m.title ?? "", start: m.start ?? 0, end: m.end ?? 0, ...(m.link && { link: m.link }), ...(m.people && { people: m.people.map((email) => ({ email })) }) } satisfies AgendaItem)
    })

    return { meetings, write, forget, refresh } as const
  })

/** Everyone's agenda, one for the server: the routes and the suggestions share what was read. */
export class Agenda extends Context.Service<Agenda, Effect.Success<ReturnType<typeof makeAgenda>> & { disconnectGoogle: (personId: string) => ReturnType<typeof GoogleCalendar.Service.disconnect> }>()("Agenda") {
  static layer = Layer.effect(
    Agenda,
    Effect.gen(function* () {
      const [store, secrets, { hub }, google] = [yield* Store, yield* Secrets, yield* Tools, yield* GoogleCalendar]
      const signedOf = (personId: string) =>
        Effect.map(store.mcpServersOf(personId), (all): Signed[] => all.filter((s) => s.enabled && s.auth === "oauth" && isSignedIn(secrets, s.id, personId)).map((server) => ({ server, email: accountOf(secrets, server.id, personId) ?? null })))
      const cloud = yield* CloudBroker
      let live: Effect.Success<ReturnType<typeof liveAgenda>>
      const agenda = yield* makeAgenda(hub, google, signedOf, (personId, paths) => live.watch(personId, paths))
      live = yield* liveAgenda(google, cloud, agenda.refresh)
      const disconnectGoogle = (personId: string) => Effect.acquireUseRelease(
        live.detach(personId),
        (channels) => google.disconnect(personId, channels),
        () => Effect.andThen(live.resume(personId), agenda.refresh(personId))
      )
      return { ...agenda, disconnectGoogle }
    })
  ).pipe(Layer.provide([GoogleCalendar.layer, CloudBroker.layer.pipe(Layer.provide(FetchHttpClient.layer))]))
}
