// Spec 031: the person's agenda. Meetings are read and written through their own calendar connector sign-in (a
// connector whose tools include a list-events read), cached per person for 5 minutes; routines are added by the handler.
import type { Agenda as AgendaData, AgendaItem, McpServer, MeetingPatch, NewMeeting } from "@zorel/contracts"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import { Cache, Context, Data, Effect, Layer, Result } from "effect"
import { FetchHttpClient } from "effect/http"
import { agendaChanged } from "#server/lib/changes"
import { CloudBroker } from "./cloud"
import { liveAgenda } from "./agenda-live"
import { isObj, toItem, zone } from "./agenda-event"
import { Store } from "#server/db"
import { CalendarFailed, GoogleCalendar } from "./google"
import { accountOf, isSignedIn } from "#server/connectors/oauth"
import { Secrets } from "#server/secrets"
import { type Hub, type RemoteTool, Tools } from "#server/connectors/tools"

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

// Signed in, but the service has no calendar behind it. Notion: "No calendar is connected for this Notion account…".
const NO_CALENDAR = /\bno calendars? (?:is |are |accounts? (?:is |are )?)?(?:connected|linked)\b/i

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

    const accountOfSigned = (s: Signed): AgendaAccount => ({ connector: s.server.name, email: s.email })
    const unread = (s: Signed): AgendaAccount => ({ ...accountOfSigned(s), error: `${s.server.name} didn't answer.` })

    // The person's first signed-in connector with a calendar, handed to `use`. One whose `use` answers undefined has no
    // calendar behind it, so the next is tried. When none is left: the last connector that couldn't be listed, if any.
    const first = Effect.fnUntraced(function* <A>(personId: string, use: (s: Signed, tools: CalendarTools) => Effect.Effect<A | undefined, CalendarFailed>) {
      let refused: Signed | undefined
      for (const s of yield* signedOf(personId)) {
        const listed = yield* Effect.result(hub.tools(s.server, personId))
        if (Result.isFailure(listed)) {
          yield* Effect.logWarning(`agenda: ${s.server.name} didn't list its tools`, listed.failure.message)
          refused = s
          continue
        }
        const tools = calendarTools(listed.success)
        const used = tools && (yield* use(s, tools))
        if (used !== undefined) return { used }
      }
      return { refused }
    })
    // A connector's answer; undefined when it has no calendar. What it complains of is written for a model (JSON, "tell the
    // user to…"), so it goes to the log and the failure carries no words: the app says it in the person's language.
    const call = Effect.fnUntraced(function* (s: Signed, tool: string, args: Record<string, unknown>, personId: string) {
      const answer = yield* Effect.result(hub.call(s.server, tool, args, personId))
      if (Result.isSuccess(answer) && !answer.success.isError) return answer.success
      const said = Result.isFailure(answer) ? answer.failure.message : textOf(answer.success)
      if (NO_CALENDAR.test(said)) return yield* Effect.as(Effect.logInfo(`agenda: ${s.server.name} has no calendar connected`, said), undefined)
      yield* Effect.logWarning(`agenda: ${s.server.name} refused ${tool}`, said)
      return yield* new CalendarFailed({ message: "" })
    })

    const look = Effect.fn("agenda.read")(function* ({ personId, from, to }: Window): Effect.fn.Return<Meetings> {
      const within = (items: ReadonlyArray<AgendaItem>) => items.filter((i) => i.dateRange ? i.end > from - 86_400_000 && i.start < to + 86_400_000 : i.end > from && i.start < to)
      const own = googleOf(personId)
      if (own) return yield* Effect.match(google.listWindow(personId, from, to).pipe(Effect.tap(({ watchPaths }) => watch?.(personId, watchPaths) ?? Effect.void)), {
        onSuccess: ({ items, primaryOnly, secondaryFailed, calendars, tasks, tasksFailure }): Meetings => ({ account: { ...own, ...(calendars.length > 0 && { calendars }), ...(primaryOnly && { primaryOnly }), ...(secondaryFailed && { secondaryFailed }), tasks, ...(tasksFailure && { tasksFailure }) }, items: within(items) }),
        // `tasks` marks the account as Google's, read or not: the screen then offers to reconnect it.
        onFailure: (error): Meetings => ({ account: { ...own, tasks: "failed", error: error.message.slice(0, 300) }, items: [] })
      }).pipe(Effect.tap(({ account }) => account?.error ? Effect.logWarning("agenda: Google Calendar wasn't read", account.error) : Effect.void))
      const read = yield* first(personId, (s, tools) => Effect.match(call(s, tools.list.name, listArgs(tools.list, from, to), personId), {
        onSuccess: (r): Meetings | undefined => r && { account: accountOfSigned(s), items: within(eventsOf(r)) },
        onFailure: (): Meetings => ({ account: unread(s), items: [] })
      })).pipe(Effect.orDie) // a failed read is already part of the answer
      return read.used ?? { account: read.refused ? unread(read.refused) : null, items: [] }
    })
    const cache = yield* Cache.makeWith(look, {
      capacity: 500,
      // Only a calendar that was read is remembered: "Try again", or a calendar connected meanwhile, must read again.
      timeToLive: (read, window) => read._tag === "Failure" || !read.value.account || read.value.account.error ? 0 : window.source === "google" ? "55 seconds" : "5 minutes"
    })

    const meetings = (personId: string, from: number, to: number) =>
      Effect.flatMap(signedOf(personId), (signed) => Cache.get(cache, new Window({ personId, from, to, source: googleOf(personId) ? "google" : signed.map((s) => s.server.id).join(",") })))

    /** A person's remembered reads, dropped on a write, a connect or a disconnect. */
    const forget = (personId: string) => Effect.flatMap(Cache.keys(cache), (keys) => Effect.forEach([...keys].filter((k) => k.personId === personId), (k) => Cache.invalidate(cache, k), { discard: true }))

    const refresh = (personId: string) => Effect.andThen(forget(personId), agendaChanged(personId))

    /** Through Google, or the connector's create or update tool. Fails with Google's own message, or an empty one for a connector's. */
    const write = Effect.fn("agenda.write")(function* (personId: string, m: MeetingPatch & Partial<NewMeeting>, eventId?: string) {
      if (googleOf(personId)) return yield* Effect.tap(google.write(personId, m, eventId), refresh(personId))
      if (m.repeat || m.dateRange || m.timeZone || m.generateMeet) return yield* new CalendarFailed({ message: "These scheduling options require a Google Calendar connection." })
      const { used, refused } = yield* first(personId, (s, tools) => {
        const tool = eventId === undefined ? tools.create : tools.update
        return tool ? call(s, tool.name, meetingArgs(tool, m, eventId), personId) : Effect.fail(new CalendarFailed({ message: "this calendar can't do that" }))
      })
      if (!used) return yield* new CalendarFailed({ message: refused ? "" : "no calendar account" })
      yield* refresh(personId)
      const j = jsonOf(used)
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
