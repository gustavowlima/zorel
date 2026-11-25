// Spec 032: Zorel's own Google Calendar sign-in, against a fake Google (no real calls).
import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { Effect } from "effect"
import { agendaReader } from "./agenda.ts"
import { googleCalendar, googleClient, googleKey } from "./google.ts"
import { Secrets, type SecretStore } from "./secrets.ts"

const secretsOf = () => Effect.runSync(Effect.provide(Effect.gen(function* () { return yield* Secrets }), Secrets.memory()))
const idToken = (email: string) => `x.${Buffer.from(JSON.stringify({ email })).toString("base64url")}.y`
const ENV = { ZOREL_ORIGIN: "http://127.0.0.1:5000", ZOREL_GOOGLE_CLIENT_ID: "desk-id" }

function fakeGoogle() {
  const calls: Array<{ url: string; init?: RequestInit | undefined }> = []
  let tokenN = 0
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init })
    if (url.startsWith("https://oauth2.googleapis.com/token")) {
      const b = new URLSearchParams(String(init?.body))
      tokenN++
      if (b.get("grant_type") === "authorization_code") {
        if (!b.get("code_verifier")) return Response.json({ error: "invalid_grant" }, { status: 400 })
        return Response.json({ access_token: `a-${b.get("code")}`, refresh_token: `r-${b.get("code")}`, expires_in: 3600, id_token: idToken(`${b.get("code")}@x.com`) })
      }
      return Response.json({ access_token: `fresh-${tokenN}`, expires_in: 3600 })
    }
    const auth = new Headers(init?.headers).get("authorization")
    if (init?.method === "POST" || init?.method === "PATCH") {
      const e = JSON.parse(String(init.body))
      return Response.json({ id: "new", start: { dateTime: "2026-11-24T13:00:00Z" }, ...e, auth })
    }
    return Response.json({ items: [{ id: "e1", summary: auth, start: { dateTime: "2026-11-24T13:00:00Z" }, end: { dateTime: "2026-11-24T14:00:00Z" }, conferenceData: { entryPoints: [{ entryPointType: "video", uri: "https://meet.google.com/x" }] } }] })
  }
  return { fetch, calls }
}

async function signIn(g: ReturnType<typeof googleCalendar>, person: string, code: string) {
  const url = new URL(g.start(person))
  await g.finish(url.searchParams.get("state")!, code)
  return url
}

test("not configured: connect says so; the Desktop client locally, the Web client on a public origin", () => {
  const g = googleCalendar(secretsOf(), { env: {} })
  expect(g.configured()).toBe(false)
  expect(() => g.start("p1")).toThrow(/isn't configured/)
  expect(googleClient(ENV)).toEqual({ id: "desk-id", secret: undefined, redirect: "http://127.0.0.1:5000/api/oauth/google/callback", fromEnv: true })
  expect(googleClient({ ...ENV, ZOREL_ORIGIN: "https://zorel.team.com" })).toBeUndefined()
  expect(googleClient({ ZOREL_ORIGIN: "https://zorel.team.com", ZOREL_GOOGLE_WEB_CLIENT_ID: "web", ZOREL_GOOGLE_WEB_CLIENT_SECRET: "s" })).toEqual({ id: "web", secret: "s", redirect: "https://zorel.team.com/api/oauth/google/callback", fromEnv: true })
})

test("the pasted client wins over the environment, is used by connect and its secret is never shown", async () => {
  const secrets = secretsOf()
  const { fetch, calls } = fakeGoogle()
  const g = googleCalendar(secrets, { fetch, env: ENV })
  await g.setClient(" mine ", "shh")
  const info = g.clientInfo()
  expect(info).toEqual({ configured: true, clientId: "mine", redirectUri: "http://127.0.0.1:5000/api/oauth/google/callback", fromEnv: false })
  expect(JSON.stringify(info)).not.toContain("shh")
  const url = await signIn(g, "ana", "ana")
  expect(url.searchParams.get("client_id")).toBe("mine")
  const body = new URLSearchParams(String(calls.at(-1)!.init!.body))
  expect([body.get("client_id"), body.get("client_secret")]).toEqual(["mine", "shh"])
  await g.clearClient()
  expect(g.clientInfo().clientId).toBe("desk-id")
  expect(googleCalendar(secretsOf(), { env: {} }).clientInfo().configured).toBe(false)
})

test("connect: PKCE + state; the state works once; each person keeps their own account", async () => {
  const secrets = secretsOf()
  const { fetch, calls } = fakeGoogle()
  const g = googleCalendar(secrets, { fetch, env: ENV })
  const url = new URL(g.start("ana"))
  expect(url.searchParams.get("code_challenge_method")).toBe("S256")
  expect(url.searchParams.get("scope")).toBe("openid email https://www.googleapis.com/auth/calendar.events")
  const state = url.searchParams.get("state")!
  await expect(g.finish("forged", "c")).rejects.toThrow(/expired/)
  expect(await g.finish(state, "ana")).toEqual({ personId: "ana", email: "ana@x.com" })
  const verifier = new URLSearchParams(String(calls.at(-1)!.init!.body)).get("code_verifier")!
  expect(createHash("sha256").update(verifier).digest("base64url")).toBe(url.searchParams.get("code_challenge")!)
  await expect(g.finish(state, "ana")).rejects.toThrow(/already used/)
  await signIn(g, "bia", "bia")
  expect([g.account("ana"), g.account("bia"), g.account("cris")]).toEqual(["ana@x.com", "bia@x.com", undefined])
  expect(secrets.get(googleKey("ana"))).toContain("a-ana")
  await g.disconnect("ana")
  expect([g.account("ana"), g.account("bia")]).toEqual([undefined, "bia@x.com"])
})

test("an expired token is refreshed with the refresh_token, which is kept", async () => {
  let now = 1_000_000
  const secrets: SecretStore = secretsOf()
  const { fetch } = fakeGoogle()
  const g = googleCalendar(secrets, { fetch, env: ENV, now: () => now })
  await signIn(g, "ana", "ana")
  expect((await g.list("ana", 0, 1))[0]?.title).toBe("Bearer a-ana")
  now += 2 * 3600_000
  expect((await g.list("ana", 0, 1))[0]?.title).toMatch(/^Bearer fresh-/)
  expect(JSON.parse(secrets.get(googleKey("ana"))!)).toMatchObject({ refresh_token: "r-ana", email: "ana@x.com" })
})

test("the agenda prefers Google when connected: events mapped (Meet link), writes through events.insert/patch", async () => {
  const { fetch, calls } = fakeGoogle()
  const g = googleCalendar(secretsOf(), { fetch, env: ENV })
  const hub = { tools: async () => [], call: async () => ({ content: [] }) }
  const reader = agendaReader(hub, undefined, undefined, g)
  expect((await reader.meetings([], "ana", 0, Date.parse("2027-01-01"))).account).toBeNull()
  await signIn(g, "ana", "ana")
  const r = await reader.meetings([], "ana", 0, Date.parse("2027-01-01"))
  expect(r.account).toEqual({ connector: "Google Agenda", email: "ana@x.com" })
  expect(r.items[0]).toMatchObject({ id: "e1", kind: "meeting", link: "https://meet.google.com/x", start: Date.parse("2026-11-24T13:00:00Z") })
  const list = new URL(calls.at(-1)!.url)
  expect(list.pathname).toBe("/calendar/v3/calendars/primary/events")
  expect([list.searchParams.get("singleEvents"), list.searchParams.get("orderBy")]).toEqual(["true", "startTime"])
  const made = await reader.write([], "ana", { title: "Sync", start: 0, end: 60_000, people: ["b@x.com"] })
  expect(made).toMatchObject({ id: "new", title: "Sync", people: [{ email: "b@x.com" }] })
  expect(calls.at(-1)!.init?.method).toBe("POST")
  await reader.write([], "ana", { title: "Later" }, "e/1")
  expect([calls.at(-1)!.init?.method, calls.at(-1)!.url.endsWith("/events/e%2F1")]).toEqual(["PATCH", true])
})
