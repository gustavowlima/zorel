// Spec 032: Zorel's own Google Calendar sign-in, against a fake Google (no real calls).
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { TestClock } from "effect/testing"
import { makeAgenda } from "./agenda"
import { googleClient, makeGoogleCalendar } from "./google"
import { googleKey, Secrets, type SecretStore } from "./secrets"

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
const run = <A, E>(name: string, f: () => Effect.Effect<A, E>) => test(name, () => Effect.runPromise(Effect.scoped(f())))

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
  expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/calendar.events")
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
  expect(r.account).toEqual({ connector: "Google Agenda", email: "ana@x.com" })
  expect(r.items[0]).toMatchObject({ id: "e1", kind: "meeting", link: "https://meet.google.com/x", start: Date.parse("2026-11-24T13:00:00Z") })
  const list = new URL(calls.at(-1)!.url)
  expect(list.pathname).toBe("/calendar/v3/calendars/primary/events")
  expect([list.searchParams.get("singleEvents"), list.searchParams.get("orderBy")]).toEqual(["true", "startTime"])
  const made = yield* agenda.write("ana", { title: "Sync", start: 0, end: 60_000, people: ["b@x.com"] })
  expect(made).toMatchObject({ id: "new", title: "Sync", people: [{ email: "b@x.com" }] })
  expect(calls.at(-1)!.method).toBe("POST")
  yield* agenda.write("ana", { title: "Later" }, "e/1")
  expect([calls.at(-1)!.method, calls.at(-1)!.url.endsWith("/events/e%2F1")]).toEqual(["PATCH", true])
}))
