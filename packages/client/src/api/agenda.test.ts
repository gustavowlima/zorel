import { expect, test } from "bun:test"
import { createEngine, EngineError, type Transport } from "../index"

const sent: { method: string; path: string; body?: unknown }[] = []
const fake = (answer: unknown): Transport => ({
  request: async (method, path, body) => {
    sent.push({ method, path, body })
    if (answer instanceof Error) throw answer
    return answer
  },
  rpc: async () => [],
  stream: () => () => {}
})

test("the agenda reads a window and decodes meetings, routine runs and the account", async () => {
  const items = [
    { id: "m", kind: "meeting", title: "Daily", start: 1, end: 2, people: [{ email: "a@x.com", answer: "declined" }], link: "meet.google.com/x" },
    { id: "r", kind: "routine", title: "Brief", start: 1, end: 1, routineId: "r1" }
  ]
  const engine = createEngine(fake({ account: { connector: "Google Calendar", email: null }, items }))
  const got = await engine.agenda.list(1000.7, 5000)
  expect(sent.at(-1)?.path).toBe("/api/agenda?from=1000&to=5000")
  expect(got.items).toHaveLength(2)
  expect(got.account?.email).toBeNull()
})

test("a calendar that refuses a write reaches the screen with its own words", async () => {
  const engine = createEngine(fake(new Error(JSON.stringify({ _tag: "AgendaFailed", message: "read-only" }))))
  const error = await engine.agenda.createMeeting({ title: "T", start: 1, end: 2 }).catch((e) => e)
  expect(error).toBeInstanceOf(EngineError)
  expect((error as EngineError).body).toEqual({ _tag: "AgendaFailed", message: "read-only" })
})

test("the Google client is saved with a secret only when one was typed", async () => {
  const info = { configured: true, clientId: "id", redirectUri: "r", fromEnv: false, cloud: false, team: false, canEdit: true }
  const engine = createEngine(fake(info))
  await engine.agenda.setGoogleClient("id")
  expect(sent.at(-1)?.body).toEqual({ clientId: "id" })
  await engine.agenda.setGoogleClient("id", "secret")
  expect(sent.at(-1)?.body).toEqual({ clientId: "id", clientSecret: "secret" })
})
