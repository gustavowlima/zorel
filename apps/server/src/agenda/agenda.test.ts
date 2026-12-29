import { expect, test } from "bun:test"
import type { McpServer } from "@zorel/contracts"
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js"
import { AgendaQuery, MeetingPatch, NewMeeting } from "@zorel/contracts"
import { Effect, Schema } from "effect"
import { TestClock } from "effect/testing"
import { makeAgenda, calendarTools, type CalendarHub, listArgs, meetingArgs } from "./agenda"
import { plannedRuns } from "#server/routines/routine-runs"
import { ConnectorFailed } from "#server/connectors/tools"

const server = (id: string, name: string): McpServer => ({ id, projectId: null, ownerId: null, name, command: "", args: [], url: "https://x", envKeys: [], mode: "approve", auth: "oauth", enabled: true, createdAt: 0 })
const tool = (name: string, properties: Record<string, unknown> = {}) => ({ name, description: "", cls: "read" as const, inputSchema: { type: "object", properties } })
const text = (v: unknown, isError = false): CallToolResult => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v) }], isError })

const H = 60 * 60_000
const FROM = Date.parse("2026-11-23T00:00:00Z")
const event = { id: "e1", summary: "Sync", start: { dateTime: "2026-11-24T13:00:00Z" }, end: { dateTime: "2026-11-24T14:00:00Z" }, hangoutLink: "https://meet.google.com/abc", attendees: [{ email: "bia@x.com", displayName: "Bia", responseStatus: "accepted" }] }

function fakeHub(answer: (name: string, args: Record<string, unknown>) => CallToolResult) {
  const calls: Array<{ server: string; name: string; args: Record<string, unknown>; personId: string }> = []
  const hub: CalendarHub = {
    tools: (s) => Effect.succeed(s.id === "gcal" ? [tool("search_threads"), tool("list_events", { calendarId: {}, timeMin: {}, timeMax: {} }), tool("create_event", { summary: {}, start: { type: "object" }, end: { type: "object" }, attendees: { type: "array", items: { type: "string" } } }), tool("update_event", { eventId: {}, summary: {} })] : [tool("search_threads")]),
    call: (s, name, args, personId) => Effect.sync(() => {
      calls.push({ server: s.id, name, args, personId })
      return answer(name, args)
    })
  }
  return { hub, calls }
}
const signed = [{ server: server("gmail", "Gmail"), email: "ana@x.com" }, { server: server("gcal", "Google Agenda"), email: "ana@x.com" }]

test("the calendar connector is the one with a list-events read", () => {
  expect(calendarTools([tool("search_threads")])).toBeUndefined()
  expect(calendarTools([tool("events.list"), tool("events.insert"), tool("events.patch")])).toMatchObject({ list: { name: "events.list" }, create: { name: "events.insert" }, update: { name: "events.patch" } })
  expect(calendarTools([tool("notion-calendar-list-events"), tool("notion-calendar-create-events")])?.create?.name).toBe("notion-calendar-create-events")
})

test("the contract: a window after its start of at most 31 days; a meeting ends after it starts", () => {
  const window = (to: number) => Schema.is(AgendaQuery)({ from: FROM, to })
  expect(window(FROM + 7 * 24 * H)).toBe(true)
  expect(window(FROM)).toBe(false)
  expect(window(FROM + 32 * 24 * H)).toBe(false)
  expect(Schema.is(NewMeeting)({ title: "Sync", start: FROM, end: FROM + H })).toBe(true)
  expect(Schema.is(NewMeeting)({ title: "Sync", start: FROM, end: FROM })).toBe(false)
  expect(Schema.is(MeetingPatch)({ end: FROM })).toBe(true) // one time alone: the calendar keeps the other
  expect(Schema.is(MeetingPatch)({ start: FROM + H, end: FROM })).toBe(false)
})

const noGoogle = { status: () => ({ configured: false, connected: false, email: null }), listWindow: () => Effect.die("no Google"), write: () => Effect.die("no Google") }
const agendaOf = (hub: CalendarHub, connectors = signed) => makeAgenda(hub, noGoogle, () => Effect.succeed(connectors))
const run = <A, E>(name: string, f: () => Effect.Effect<A, E>) => test(name, () => Effect.runPromise(Effect.provide(f(), TestClock.layer())))

run("meetings are read with the caller's own sign-in, mapped, and cached per person for 5 minutes", () => Effect.gen(function* () {
  const { hub, calls } = fakeHub(() => text({ items: [event] }))
  const agenda = yield* agendaOf(hub)
  const a = yield* agenda.meetings("ana", FROM, FROM + 7 * 24 * H)
  expect(a.account).toEqual({ connector: "Google Agenda", email: "ana@x.com" })
  expect(a.items).toEqual([{ id: "e1", kind: "meeting", title: "Sync", start: Date.parse("2026-11-24T13:00:00Z"), end: Date.parse("2026-11-24T14:00:00Z"), link: "https://meet.google.com/abc", people: [{ email: "bia@x.com", name: "Bia", answer: "accepted" }] }])
  expect(calls).toEqual([{ server: "gcal", name: "list_events", args: { calendarId: "primary", timeMin: new Date(FROM).toISOString(), timeMax: new Date(FROM + 7 * 24 * H).toISOString() }, personId: "ana" }])
  yield* agenda.meetings("ana", FROM, FROM + 7 * 24 * H)
  expect(calls.length).toBe(1) // cached
  yield* agenda.meetings("bia", FROM, FROM + 7 * 24 * H)
  expect(calls.map((c) => c.personId)).toEqual(["ana", "bia"]) // never another person's cache
  yield* TestClock.adjust("5 minutes")
  yield* agenda.meetings("ana", FROM, FROM + 7 * 24 * H)
  expect(calls.length).toBe(3)
}))

run("no calendar sign-in: account null; a connector error is reported in plain words, not thrown, and the next look reads again", () => Effect.gen(function* () {
  const { hub, calls } = fakeHub(() => text("token expired", true))
  const agenda = yield* agendaOf(hub)
  expect(yield* (yield* agendaOf(hub, [signed[0]!])).meetings("ana", FROM, FROM + H)).toEqual({ account: null, items: [] })
  expect(yield* agenda.meetings("ana", FROM, FROM + H)).toEqual({ account: { connector: "Google Agenda", email: "ana@x.com", error: "Google Agenda didn't answer." }, items: [] })
  yield* agenda.meetings("ana", FROM, FROM + H)
  expect(calls.length).toBe(2) // "Try again" is not answered from memory
  const broken: CalendarHub = { tools: () => Effect.fail(new ConnectorFailed({ message: "offline", cause: new Error("offline") })), call: () => Effect.succeed(text("")) }
  expect((yield* (yield* agendaOf(broken)).meetings("ana", FROM, FROM + H)).account?.error).toBe("Google Agenda didn't answer.")
}))

// Notion signed in, with no calendar of its own: its tools list events, and answer the model that there is none.
run("a connector with no calendar behind it is not connected: the next one is used, for reads and writes, else none", () => Effect.gen(function* () {
  const none = text({ code: "validation_error", message: "No calendar is connected for this Notion account and workspace, so Calendar tools won't work. Don't call Calendar tools again in this conversation unless the user says they connected one." }, true)
  const asked: string[] = []
  const hub: CalendarHub = {
    tools: () => Effect.succeed([tool("list_events"), tool("create_event")]),
    call: (s, name) => Effect.sync(() => (asked.push(`${s.id}:${name}`), s.id === "notion" ? none : text(name === "list_events" ? [event] : event)))
  }
  const notion = { server: server("notion", "Notion"), email: "ana@x.com" }
  const alone = yield* agendaOf(hub, [notion])
  expect(yield* alone.meetings("ana", FROM, FROM + H)).toEqual({ account: null, items: [] })
  expect((yield* Effect.flip(alone.write("ana", { title: "x", start: FROM, end: FROM + H }))).message).toBe("no calendar account")
  asked.length = 0
  const both = yield* agendaOf(hub, [notion, signed[1]!])
  const read = yield* both.meetings("ana", FROM, FROM + 7 * 24 * H)
  expect([read.account?.connector, read.items.length]).toEqual(["Google Agenda", 1])
  expect((yield* both.write("ana", { title: "x", start: FROM, end: FROM + H })).id).toBe("e1")
  expect(asked).toEqual(["notion:list_events", "gcal:list_events", "notion:create_event", "gcal:create_event"])
}))

run("writes go through the create/update tool with the schema's own names, and drop the person's cache", () => Effect.gen(function* () {
  const { hub, calls } = fakeHub((name) => (name === "list_events" ? text([]) : text(event)))
  const agenda = yield* agendaOf(hub)
  yield* agenda.meetings("ana", FROM, FROM + H)
  const made = yield* agenda.write("ana", { title: "Sync", start: FROM, end: FROM + H, people: ["bia@x.com"] })
  expect(made.id).toBe("e1")
  expect(calls[1]).toEqual({ server: "gcal", name: "create_event", args: { summary: "Sync", start: { dateTime: new Date(FROM).toISOString() }, end: { dateTime: new Date(FROM + H).toISOString() }, attendees: ["bia@x.com"] }, personId: "ana" })
  yield* agenda.write("ana", { title: "Renamed" }, "e1")
  expect(calls[2]?.args).toEqual({ eventId: "e1", summary: "Renamed" })
  yield* agenda.meetings("ana", FROM, FROM + H)
  expect(calls.length).toBe(4) // read again after the write
  const { hub: failing } = fakeHub(() => text("forbidden", true))
  expect((yield* Effect.flip((yield* agendaOf(failing)).write("ana", { title: "x", start: FROM, end: FROM + H }))).message).toBe("") // a tool's words are for a model: the app has its own
  expect((yield* Effect.flip((yield* agendaOf(fakeHub(() => text("")).hub, [signed[0]!])).write("ana", { title: "x" }))).message).toBe("no calendar account")
}))

test("meetingArgs falls back to Google's names when the schema says nothing", () => {
  expect(meetingArgs(tool("x"), { title: "T", people: ["a@x.com"] }, "e9")).toEqual({ eventId: "e9", summary: "T", attendees: [{ email: "a@x.com" }] })
})

test("routine items: enabled routines' runs in the range (the handler's expansion)", () => {
  const r = { id: "r1", cron: "0 9 * * *", schedule: null, onDayStart: false, enabled: true }
  const runs = plannedRuns([r, { ...r, id: "r2", enabled: false }], "UTC", 480, FROM, FROM + 3 * 24 * H)
  expect(runs.map((x) => [x.routineId, new Date(x.at).toISOString()])).toEqual([["r1", "2026-11-23T09:00:00.000Z"], ["r1", "2026-11-24T09:00:00.000Z"], ["r1", "2026-11-25T09:00:00.000Z"]])
})

// Notion Calendar's list tool requires a time zone; one that doesn't ask gets none.
test("a calendar that asks for the time zone gets this computer's zone", () => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  expect(listArgs(tool("notion-calendar-list-events", { timeZone: {}, startTime: {}, endTime: {} }), 0, 1000)).toEqual({ timeZone: zone, startTime: new Date(0).toISOString(), endTime: new Date(1000).toISOString() })
  expect("timeZone" in listArgs(tool("list_events", { timeMin: {}, timeMax: {} }), 0, 1000)).toBe(false)
})
