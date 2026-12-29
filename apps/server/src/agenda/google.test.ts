// Spec 032: Zorel's own Google Calendar sign-in, against a fake Google (no real calls).
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { GOOGLE_DRIVE_SCOPE, GOOGLE_SCOPES } from "@zorel/contracts/cloud"
import { Effect, Fiber, Layer, type Scope } from "effect"
import { FetchHttpClient } from "effect/http"
import { TestClock } from "effect/testing"
import { makeAgenda } from "./agenda"
import { googleClient, makeGoogleCalendar } from "./google"
import { googleKey, Secrets, type SecretStore } from "#server/secrets"

const secretsOf = () => Effect.runSync(Effect.provide(Effect.gen(function* () { return yield* Secrets }), Secrets.memory()))
const idToken = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.y`
const ENV = { ZOREL_ORIGIN: "http://127.0.0.1:5000", ZOREL_GOOGLE_CLIENT_ID: "desk-id" }

function fakeGoogle() {
  const calls: Array<{ url: string; method: string; body: string }> = []
  let tokenN = 0
  const fetch = (async (to: URL, init: RequestInit) => {
    const url = String(to)
    const body = init.body ? await new Response(init.body).text() : ""
    calls.push({ url, method: init.method!, body })
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const b = new URLSearchParams(body)
      tokenN++
      if (b.get("grant_type") === "authorization_code") {
        if (!b.get("code_verifier")) return Response.json({ error: "invalid_grant" }, { status: 400 })
        return Response.json({ access_token: `a-${b.get("code")}`, refresh_token: `r-${b.get("code")}`, expires_in: 3600, id_token: idToken(`${b.get("code")}@x.com`) })
      }
      return Response.json({ access_token: `fresh-${tokenN}`, expires_in: 3600 })
    }
    const auth = new Headers(init.headers).get("authorization")
    if (init.method === "POST" || init.method === "PATCH") {
      const e = JSON.parse(body)
      return Response.json({ id: "new", start: { dateTime: "2026-11-24T13:00:00Z" }, ...e, auth })
    }
    return Response.json({ items: [{ id: "e1", summary: auth, start: { dateTime: "2026-11-24T13:00:00Z" }, end: { dateTime: "2026-11-24T14:00:00Z" }, conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/x" }] } }] })
  }) as unknown as typeof globalThis.fetch
  return { fetch, calls }
}
const googleOf = (secrets: SecretStore, env: Record<string, string | undefined>, fetch = fakeGoogle().fetch) =>
  makeGoogleCalendar(env).pipe(Effect.provide(Layer.mergeAll(FetchHttpClient.layer, Layer.succeed(Secrets, secrets))), Effect.provideService(FetchHttpClient.Fetch, fetch))

const signIn = Effect.fnUntraced(function* (g: Effect.Success<ReturnType<typeof makeGoogleCalendar>>, person: string, code: string) {
  const url = new URL(yield* g.start(person))
  yield* g.finish(url.searchParams.get("state")!, code)
  return url
})
const run = <A, E>(name: string, f: () => Effect.Effect<A, E, Scope.Scope>) => test(name, () => Effect.runPromise(Effect.scoped(f())))

test("the Desktop client locally, the Web client on a public origin", () => {
  expect(googleClient(ENV)).toEqual({ id: "desk-id", secret: undefined, redirect: "http://127.0.0.1:5000/api/oauth/google/callback", fromEnv: true })
  expect(googleClient({ ...ENV, ZOREL_ORIGIN: "https://zorel.team.com" })).toBeUndefined()
  expect(googleClient({ ZOREL_ORIGIN: "https://zorel.team.com", ZOREL_GOOGLE_WEB_CLIENT_ID: "web", ZOREL_GOOGLE_WEB_CLIENT_SECRET: "s" })).toEqual({ id: "web", secret: "s", redirect: "https://zorel.team.com/api/oauth/google/callback", fromEnv: true })
})

test("Zorel's own client serves the computer's app when nothing else is set, and never a hosted server", () => {
  const own = { id: "zorel-id", secret: "z" }
  expect(googleClient({ ZOREL_ORIGIN: "http://127.0.0.1:5000" }, undefined, own)).toMatchObject({ id: "zorel-id", secret: "z", fromEnv: true })
  expect(googleClient(ENV, undefined, own)).toMatchObject({ id: "desk-id", secret: undefined }) // never one's id with the other's secret
  expect(googleClient({ ZOREL_ORIGIN: "https://zorel.team.com" }, undefined, own)).toBeUndefined()
})

run("another client can't use the account connected with the one before: it reads as not connected, and is back with it", () => Effect.gen(function* () {
  const g = yield* googleOf(secretsOf(), ENV)
  yield* signIn(g, "ana", "ana")
  yield* g.setClient("mine", "shh")
  expect(g.status("ana").connected).toBe(false)
  yield* g.clearClient
  expect(g.status("ana").connected).toBe(true)
}))

run("not configured: connect says so", () => Effect.gen(function* () {
  const g = yield* googleOf(secretsOf(), {})
  expect(g.configured()).toBe(false)
  expect((yield* Effect.flip(g.start("p1"))).message).toContain("isn't configured")
}))

run("the pasted client wins over the environment, is used by connect and its secret is never shown", () => Effect.gen(function* () {
  const { fetch, calls } = fakeGoogle()
  const g = yield* googleOf(secretsOf(), ENV, fetch)
  yield* g.setClient(" mine ", "shh")
  const info = g.clientInfo()
  expect(info).toEqual({ configured: true, clientId: "mine", redirectUri: "http://127.0.0.1:5000/api/oauth/google/callback", fromEnv: false, cloud: false })
  expect(JSON.stringify(info)).not.toContain("shh")
  const url = yield* signIn(g, "ana", "ana")
  expect(url.searchParams.get("client_id")).toBe("mine")
  const body = new URLSearchParams(calls.at(-1)!.body)
  expect([body.get("client_id"), body.get("client_secret")]).toEqual(["mine", "shh"])
  yield* g.clearClient
  expect(g.clientInfo().clientId).toBe("desk-id")
  expect((yield* googleOf(secretsOf(), {})).clientInfo().configured).toBe(false)
}))

run("connect: PKCE + state; the state works once; each person keeps their own account", () => Effect.gen(function* () {
  const secrets = secretsOf()
  const { fetch, calls } = fakeGoogle()
  const g = yield* googleOf(secrets, ENV, fetch)
  const url = new URL(yield* g.start("ana"))
  expect(url.searchParams.get("code_challenge_method")).toBe("S256")
  expect(url.searchParams.get("scope")).toBe(`openid email ${GOOGLE_SCOPES.calendar}`)
  const state = url.searchParams.get("state")!
  expect((yield* Effect.flip(g.finish("forged", "c"))).message).toContain("expired")
  expect(yield* g.finish(state, "ana")).toEqual({ personId: "ana", email: "ana@x.com" })
  const verifier = new URLSearchParams(calls.at(-1)!.body).get("code_verifier")!
  expect(createHash("sha256").update(verifier).digest("base64url")).toBe(url.searchParams.get("code_challenge")!)
  expect((yield* Effect.flip(g.finish(state, "ana"))).message).toContain("already used")
  yield* signIn(g, "bia", "bia")
  expect([g.account("ana"), g.account("bia"), g.account("cris")]).toEqual(["ana@x.com", "bia@x.com", undefined])
  expect(secrets.get(googleKey("ana"))).toContain("a-ana")
  yield* g.disconnect("ana")
  expect([g.account("ana"), g.account("bia")]).toEqual([undefined, "bia@x.com"])
}))

run("an expired token is refreshed once for all who ask, with the refresh_token, which is kept", () => Effect.gen(function* () {
  const secrets: SecretStore = secretsOf()
  const { fetch, calls } = fakeGoogle()
  const g = yield* googleOf(secrets, ENV, fetch)
  yield* signIn(g, "ana", "ana")
  expect((yield* g.list("ana", 0, 1))[0]?.title).toBe("Bearer a-ana")
  yield* TestClock.adjust("2 hours")
  const both = yield* Effect.all([g.list("ana", 0, 1), g.list("ana", 0, 1)], { concurrency: 2 })
  expect(both.map((l) => l[0]?.title)).toEqual(["Bearer fresh-2", "Bearer fresh-2"])
  expect(calls.filter((c) => c.body.includes("grant_type=refresh_token"))).toHaveLength(1)
  expect(JSON.parse(secrets.get(googleKey("ana"))!)).toMatchObject({ refresh_token: "r-ana", email: "ana@x.com" })
}).pipe(Effect.provide(TestClock.layer())))

run("what Google refuses is told in its own words; an answer that isn't JSON, by its status", () => Effect.gen(function* () {
  let answer = () => Response.json({ error: { message: "Rate limit" } }, { status: 429 })
  const google = fakeGoogle()
  const g = yield* googleOf(secretsOf(), ENV, ((to: URL, init: RequestInit) => (String(to).includes("/calendar/") ? Promise.resolve(answer()) : google.fetch(to, init))) as typeof globalThis.fetch)
  yield* signIn(g, "ana", "ana")
  expect((yield* Effect.flip(g.list("ana", 0, 1))).message).toBe("Rate limit")
  answer = () => new Response("<html>", { status: 502 })
  expect((yield* Effect.flip(g.list("ana", 0, 1))).message).toBe("Google Calendar answered 502")
}))

run("the agenda prefers Google when connected: events mapped (Meet link), writes through events.insert/patch", () => Effect.gen(function* () {
  const { fetch, calls } = fakeGoogle()
  const g = yield* googleOf(secretsOf(), ENV, fetch)
  const agenda = yield* makeAgenda({ tools: () => Effect.succeed([]), call: () => Effect.succeed({ content: [] }) }, g, () => Effect.succeed([]))
  expect((yield* agenda.meetings("ana", 0, Date.parse("2027-01-01"))).account).toBeNull()
  yield* signIn(g, "ana", "ana")
  const r = yield* agenda.meetings("ana", 0, Date.parse("2027-01-01"))
  expect(r.account).toEqual({ connector: "Google Agenda", email: "ana@x.com", primaryOnly: true, tasks: "permission" })
  expect(r.items[0]).toMatchObject({ id: "e1", kind: "meeting", link: "https://meet.google.com/x", start: Date.parse("2026-11-24T13:00:00Z") })
  const list = new URL(calls.at(-1)!.url)
  expect(list.pathname).toBe("/calendar/v3/calendars/primary/events")
  expect([list.searchParams.get("singleEvents"), list.searchParams.get("orderBy")]).toEqual(["true", "startTime"])
  const made = yield* agenda.write("ana", { title: "Sync", start: 0, end: 60_000, people: ["b@x.com"] })
  expect(made).toMatchObject({ id: "new", title: "Sync", people: [{ email: "b@x.com" }] })
  expect(calls.at(-1)!.method).toBe("POST")
  yield* agenda.write("ana", { title: "Later" }, "e/1")
  const edited = new URL(calls.at(-1)!.url)
  expect(calls.at(-1)!.method).toBe("PATCH")
  expect(edited.pathname).toBe("/calendar/v3/calendars/primary/events/e%2F1")
  expect(edited.searchParams.get("conferenceDataVersion")).toBe("1")
}))

run("a guest edit preserves retained attendees and guards against a concurrent Google change", () => Effect.gen(function* () {
  const base = fakeGoogle()
  const keep = { email: "Keep@example.com", responseStatus: "accepted", optional: true, comment: "Confirmed" }
  const remove = { email: "remove@example.com", responseStatus: "declined" }
  const event = { id: "event", start: { dateTime: "2026-12-18T12:00:00Z" }, attendees: [keep, remove] }
  const methods: string[] = []
  let omitted = false
  const fetch = (async (input: URL, init: RequestInit) => {
    const url = new URL(input)
    if (url.hostname === "oauth2.googleapis.com") return base.fetch(input, init)
    methods.push(init.method!)
    if (init.method === "GET") return Response.json({ ...event, attendeesOmitted: omitted }, { headers: { etag: '"from-google"' } })
    const body = JSON.parse(await new Response(init.body).text())
    if (body.summary === "New title") {
      expect(body).not.toHaveProperty("attendees")
    } else {
      expect(new Headers(init.headers).get("if-match")).toBe('"from-google"')
      expect(body.attendees).toEqual([keep, { email: "new@example.com" }])
    }
    return Response.json({ ...event, ...body })
  }) as typeof globalThis.fetch
  const google = yield* googleOf(secretsOf(), ENV, fetch)
  yield* signIn(google, "ana", "ana")
  yield* google.write("ana", { title: "New title" }, event.id)
  expect(methods).toEqual(["PATCH"])
  yield* google.write("ana", { people: ["keep@example.com", "new@example.com"] }, event.id)
  expect(methods).toEqual(["PATCH", "GET", "PATCH"])
  omitted = true
  const refusal = yield* Effect.flip(google.write("ana", { people: [] }, event.id))
  expect(refusal.message).toContain("complete guest list")
  expect(methods).toEqual(["PATCH", "GET", "PATCH", "GET"])
}))

run("instant Meet starts an event, reads the pending conference, and recovers a duplicate submission", () => Effect.gen(function* () {
  const base = fakeGoogle()
  const id = "a".repeat(32)
  const event = { id, summary: "Quick meeting", start: { dateTime: "2026-12-18T12:00:00Z" }, end: { dateTime: "2026-12-18T12:30:00Z" } }
  let inserts = 0
  const fetch = (async (to: URL, init: RequestInit) => {
    const url = new URL(to)
    if (!url.pathname.includes("/calendars/primary/events")) return base.fetch(to, init)
    if (init.method === "POST") {
      inserts++
      expect(url.searchParams.get("conferenceDataVersion")).toBe("1")
      expect(JSON.parse(await new Response(init.body).text())).toMatchObject({
        id, summary: "Quick meeting", conferenceData: { createRequest: { requestId: id, conferenceSolutionKey: { type: "hangoutsMeet" } } }
      })
      return inserts === 1
        ? Response.json({ ...event, conferenceData: { createRequest: { status: { statusCode: "pending" } } } })
        : new Response(null, { status: 409 })
    }
    expect(url.pathname.endsWith("/events/" + id)).toBe(true)
    return Response.json({ ...event, hangoutLink: "https://meet.google.com/abc-defg-hij" })
  }) as typeof globalThis.fetch
  const google = yield* googleOf(secretsOf(), ENV, fetch)
  yield* signIn(google, "ana", "ana")
  expect((yield* google.startMeeting("ana", { title: "Quick meeting", requestId: id })).status).toBe("pending")
  expect(yield* google.conference("ana", id)).toMatchObject({ status: "ready", item: { id, link: "https://meet.google.com/abc-defg-hij" } })
  expect((yield* google.startMeeting("ana", { title: "Quick meeting", requestId: id })).item.id).toBe(id)
}))

run("adds a Meet link to an existing event and saves scheduled meeting details", () => Effect.gen(function* () {
  const link = "https://meet.google.com/abc-defg-hij"
  const event = { id: "original", etag: '"first"', summary: "Review", start: { dateTime: "2026-12-18T12:00:00Z" }, end: { dateTime: "2026-12-18T13:00:00Z" }, location: "Studio", description: "Agenda" }
  let createdConference = false
  let patches = 0
  const fetch = (async (input: URL, init: RequestInit) => {
    const url = new URL(input)
    if (url.hostname === "oauth2.googleapis.com") return Response.json({ access_token: "access" })
    if (init.method === "GET") return Response.json(createdConference ? { ...event, hangoutLink: link } : event)
    const body = JSON.parse(await new Response(init.body).text())
    if (init.method === "PATCH") {
      patches++
      expect(url.pathname.endsWith("/events/original")).toBe(true)
      expect(url.searchParams.get("conferenceDataVersion")).toBe("1")
      expect(new Headers(init.headers).get("if-match")).toBe('"first"')
      expect(Object.keys(body)).toEqual(["conferenceData"])
      expect(body.conferenceData.createRequest).toMatchObject({ conferenceSolutionKey: { type: "hangoutsMeet" } })
      createdConference = true
      return Response.json({ ...event, conferenceData: { createRequest: { status: { statusCode: "pending" } } } })
    }
    expect(body).toMatchObject({ summary: "Weekly review", location: "Studio", description: "Pauta", recurrence: ["RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;COUNT=4"], conferenceData: { createRequest: { conferenceSolutionKey: { type: "hangoutsMeet" } } }, start: { timeZone: "America/Sao_Paulo" } })
    return Response.json({ ...event, ...body })
  }) as typeof globalThis.fetch
  const google = yield* googleOf(secretsOf(), ENV, fetch)
  yield* signIn(google, "ana", "ana")
  expect(yield* google.addConference("ana", "original")).toMatchObject({ item: { id: "original", location: "Studio", description: "Agenda" }, status: "pending" })
  expect(yield* google.addConference("ana", "original")).toMatchObject({ status: "ready", item: { link } })
  expect(patches).toBe(1)
  expect(yield* google.write("ana", { title: "Weekly review", location: "Studio", description: "Pauta", timeZone: "America/Sao_Paulo", generateMeet: true, repeat: { frequency: "weekly", interval: 2, weekdays: ["MO", "FR"], end: { kind: "count", count: 4 } }, start: Date.parse(event.start.dateTime), end: Date.parse(event.end.dateTime) })).toMatchObject({ recurring: true, location: "Studio", description: "Pauta" })
}))

run("syncs paginated calendars and tasks while preserving date-only data and legacy consent", () => Effect.gen(function* () {
  const calls: string[] = []
  let taskError: { message: string; details?: { reason: string }[] } | undefined
  const fetch = (async (to: URL, init: RequestInit) => {
    const url = new URL(to)
    const page = url.searchParams.get("pageToken")
    calls.push(url.pathname)
    if (url.hostname === "oauth2.googleapis.com") {
      const body = await new Response(init.body).text()
      const expanded = new URLSearchParams(body).get("code") === "expanded"
      return Response.json({ access_token: "access", ...(expanded && { scope: GOOGLE_SCOPES.calendar }) })
    }
    const event = { id: "shared-id", summary: "Whole day", start: { date: "2026-12-18" }, end: { date: "2026-12-19" } }
    switch (url.pathname) {
      case "/calendar/v3/users/me/calendarList":
        return Response.json(page ? { items: [{ id: "shared", selected: true, summary: "Shared" }, { id: "br#holiday@group.v.calendar.google.com", selected: true, summary: "Holidays" }, { id: "sp#holiday@group.v.calendar.google.com", selected: true, summary: "Regional" }] } :
          { items: [{ id: "ana@x.com", primary: true }, { id: "hidden", selected: false }], nextPageToken: "calendars-2" })
      case "/calendar/v3/calendars/primary/events":
        return Response.json(page ? { items: [{ ...event, id: "second-page" }] } : { items: [event], nextPageToken: "events-2" })
      case "/calendar/v3/calendars/br%23holiday%40group.v.calendar.google.com/events":
      case "/calendar/v3/calendars/sp%23holiday%40group.v.calendar.google.com/events":
        return Response.json({ items: [{ id: `h-${url.pathname.length}`, summary: "Natal", start: { date: "2026-12-18" }, end: { date: "2026-12-19" } }] })
      case "/calendar/v3/calendars/shared/events":
        return Response.json({ items: [event] })
      case "/tasks/v1/users/@me/lists":
        return taskError ? Response.json({ error: taskError }, { status: 403 }) : Response.json({ items: [{ id: "home", title: "Home" }] })
      case "/tasks/v1/lists/home/tasks":
        return Response.json(page ? { items: [{ id: "write", title: "Write", due: "2026-12-18T00:00:00.000Z" }] } :
          { items: [{ id: "undated", title: "Undated" }], nextPageToken: "tasks-2" })
      default:
        return Response.json({ error: { message: "Unexpected request" } }, { status: 500 })
    }
  }) as typeof globalThis.fetch
  const g = yield* googleOf(secretsOf(), ENV, fetch)
  const from = Date.parse("2026-12-17T23:00:00Z")
  const to = Date.parse("2026-12-18T23:00:00Z")
  yield* signIn(g, "ana", "legacy")
  const before = g.status("ana").connectionId
  expect(yield* g.listWindow("ana", from, to)).toMatchObject({ primaryOnly: true, tasks: "permission" })
  expect(calls.filter((path) => path.startsWith("/tasks") || path.endsWith("calendarList"))).toEqual([])
  yield* signIn(g, "ana", "expanded")
  expect(g.status("ana").connectionId).not.toBe(before)
  const view = yield* g.listWindow("ana", from, to)
  expect(view).toMatchObject({ primaryOnly: false, tasks: "ready" })
  expect(view.calendars.map(({ name }) => name)).toEqual(["Shared", "Holidays", "Regional"])
  expect(view.items).toHaveLength(5) // the two holiday calendars' "Natal" count once
  expect(view.items.find(({ calendarName }) => calendarName === "Shared")).toMatchObject({
    id: expect.stringMatching(/^secondary:/), readOnly: true, dateRange: { start: "2026-12-18", end: "2026-12-19" }
  })
  expect(view.items.find(({ kind }) => kind === "googleTask")).toMatchObject({
    title: "Write", calendarName: "Home", readOnly: true, dateRange: { start: "2026-12-18", end: "2026-12-19" }
  })
  expect(calls).not.toContain("/calendar/v3/calendars/hidden/events")
  taskError = { message: "API unavailable" }
  const partial = yield* g.listWindow("ana", from, to)
  expect(partial.tasks).toBe("failed")
  expect(partial.items).toHaveLength(4)
  expect(partial.tasksFailure).toBeUndefined()
  taskError = { message: "API disabled", details: [{ reason: "SERVICE_DISABLED" }] }
  expect(yield* g.listWindow("ana", from, to)).toMatchObject({ tasks: "failed", tasksFailure: "api_disabled" })
}))

run("deleting an event is scoped to the caller's calendar and preserves the recurring series", () => Effect.gen(function* () {
  const base = fakeGoogle()
  const requests: { method: string; url: URL; headers: Headers }[] = []
  const fetch = (async (input: URL, init: RequestInit) => {
    const url = new URL(input)
    if (url.hostname === "oauth2.googleapis.com") return base.fetch(input, init)
    requests.push({ method: init.method!, url, headers: new Headers(init.headers) })
    if (init.method === "DELETE") return new Response(null, { status: 204 })
    return Response.json({
      id: "series_20261218", recurringEventId: "series",
      start: { dateTime: "2026-12-18T13:00:00Z" }, etag: '"saved"'
    })
  }) as unknown as typeof globalThis.fetch
  const g = yield* googleOf(secretsOf(), ENV, fetch)
  yield* signIn(g, "ana", "ana")
  yield* g.deleteMeeting("ana", "series_20261218")
  expect(requests.map(({ method }) => method)).toEqual(["GET", "DELETE"])
  const sent = requests[1]!
  expect(sent.url.pathname).toBe("/calendar/v3/calendars/primary/events/series_20261218")
  expect(sent.url.searchParams.get("sendUpdates")).toBe("all")
  expect(sent.headers.get("authorization")).toBe("Bearer a-ana")
  expect(sent.headers.get("if-match")).toBe('"saved"')
  expect((yield* Effect.flip(g.deleteMeeting("ana", "secondary:calendar:e1"))).message).toContain("read-only")
  expect(requests).toHaveLength(2)
}))

run("disconnect invalidates an unused OAuth return only for the disconnected person", () => Effect.gen(function* () {
  const fake = fakeGoogle()
  const g = yield* googleOf(secretsOf(), ENV, fake.fetch)
  const ana = new URL(yield* g.start("ana")).searchParams.get("state")!
  const bruno = new URL(yield* g.start("bruno")).searchParams.get("state")!
  yield* g.disconnect("ana")
  expect(g.startedBy(ana)).toBeUndefined()
  expect((yield* Effect.flip(g.finish(ana, "ana"))).message).toContain("expired")
  expect(fake.calls).toHaveLength(0)
  yield* g.finish(bruno, "bruno")
  expect(g.status("bruno").connected).toBe(true)
  expect(g.status("ana").connected).toBe(false)
}))

run("a token exchange already in progress cannot restore a disconnected calendar", () => Effect.gen(function* () {
  const fake = fakeGoogle()
  const started = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const fetcher: typeof fetch = Object.assign(async (...args: Parameters<typeof fetch>) => {
    started.resolve()
    await resume.promise
    return fake.fetch(...args)
  }, { preconnect: fake.fetch.preconnect })
  const g = yield* googleOf(secretsOf(), ENV, fetcher)
  const state = new URL(yield* g.start("ana")).searchParams.get("state")!
  const finishing = yield* Effect.forkScoped(Effect.flip(g.finish(state, "ana")))
  yield* Effect.promise(() => started.promise)
  yield* g.disconnect("ana")
  resume.resolve()
  expect((yield* Fiber.join(finishing)).message).toContain("expired")
  expect(g.status("ana").connected).toBe(false)
}))

run("disconnect drops the local grant before stopping known Google watch channels", () => Effect.gen(function* () {
  const fake = fakeGoogle()
  const secrets = secretsOf()
  const stopped: Array<{ authorization: string | null; body: unknown }> = []
  const fetcher: typeof fetch = Object.assign(async (...args: Parameters<typeof fetch>) => {
    const [url, init] = args
    if (String(url).endsWith("/channels/stop")) {
      expect(secrets.get(googleKey("ana"))).toBeFalsy()
      stopped.push({ authorization: new Headers(init?.headers).get("authorization"), body: await new Response(init?.body).json() })
      return new Response(null, { status: 204 })
    }
    return fake.fetch(...args)
  }, { preconnect: fake.fetch.preconnect })
  const g = yield* googleOf(secrets, ENV, fetcher)
  yield* signIn(g, "ana", "ana")
  yield* g.disconnect("ana", [{ id: "channel-a", resourceId: "resource-a" }])
  expect(g.status("ana").connected).toBe(false)
  expect(stopped).toEqual([{ authorization: "Bearer a-ana", body: { id: "channel-a", resourceId: "resource-a" } }])
}))

run("a watch confirmed after disconnect is removed with the credential that created it", () => Effect.gen(function* () {
  const started = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const fake = fakeGoogle()
  const stoppedWith: Array<string | null> = []
  const fetcher: typeof fetch = Object.assign(async (...args: Parameters<typeof fetch>) => {
    const [url, init] = args
    if (String(url).endsWith("/events/watch")) {
      started.resolve()
      await resume.promise
      return Response.json({ resourceId: "resource-a", expiration: String(Date.now() + 60_000) })
    }
    if (String(url).endsWith("/channels/stop")) {
      stoppedWith.push(new Headers(init?.headers).get("authorization"))
      return new Response(null, { status: 204 })
    }
    return fake.fetch(...args)
  }, { preconnect: fake.fetch.preconnect })
  const g = yield* googleOf(secretsOf(), ENV, fetcher)
  yield* signIn(g, "ana", "ana")
  const watch = yield* Effect.forkScoped(Effect.flip(g.watch("ana", "https://www.googleapis.com/calendar/v3/calendars/primary/events/watch", {
    id: "channel-a", token: "channel-test-token", address: "https://fixture.test/calendar", expiration: Date.now() + 60_000
  })))
  yield* Effect.promise(() => started.promise)
  yield* g.disconnect("ana")
  resume.resolve()
  expect((yield* Fiber.join(watch)).message).toContain("connection changed")
  expect(stoppedWith).toEqual(["Bearer a-ana"])
}))

run("a sheet goes to their Drive only after they allow it, and connecting again keeps that", () => Effect.gen(function* () {
  const sent: Array<{ url: string; type: string | null; body: string }> = []
  let scope = GOOGLE_SCOPES.calendar
  const fetch = (async (to: URL, init: RequestInit) => {
    const url = String(to)
    if (url.includes("/token")) return Response.json({ access_token: "a", refresh_token: "r", expires_in: 3600, id_token: idToken("ana@x.com"), scope })
    sent.push({ url, type: new Headers(init.headers).get("content-type"), body: await new Response(init.body).text() })
    return Response.json({ webViewLink: "https://docs.google.com/spreadsheets/d/1/edit" })
  }) as unknown as typeof globalThis.fetch
  const g = yield* googleOf(secretsOf(), ENV, fetch)
  expect((yield* signIn(g, "ana", "ana")).searchParams.get("scope")).not.toContain("drive")
  expect(g.hasDrive("ana")).toBe(false)
  const asked = new URL(yield* g.start("ana", () => true, true))
  expect(asked.searchParams.get("scope")).toContain(GOOGLE_DRIVE_SCOPE)
  scope = `${GOOGLE_SCOPES.calendar} ${GOOGLE_DRIVE_SCOPE}`
  yield* g.finish(asked.searchParams.get("state")!, "ana")
  expect(g.hasDrive("ana")).toBe(true)
  expect(yield* g.createSheet("ana", 'Orçamento "26"', new TextEncoder().encode("XLSX"))).toBe("https://docs.google.com/spreadsheets/d/1/edit")
  expect(sent[0]!.url).toContain("/upload/drive/v3/files?uploadType=multipart")
  expect(sent[0]!.body).toContain(JSON.stringify({ name: 'Orçamento "26"', mimeType: "application/vnd.google-apps.spreadsheet" }))
  expect(sent[0]!.body).toContain(`\r\n\r\nXLSX\r\n--${sent[0]!.type!.split("boundary=")[1]}--`)
  expect(new URL(yield* g.start("ana")).searchParams.get("scope")).toContain(GOOGLE_DRIVE_SCOPE)
}))
