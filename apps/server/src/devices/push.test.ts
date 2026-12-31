import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { Store } from "#server/db"
import { notifyPerson, Push } from "./push"
import { WebPush } from "./web-push"

const run = <A>(path: string, f: (r: typeof Store.Service) => Effect.Effect<A>, send?: (m: ReadonlyArray<unknown>) => Effect.Effect<void>) =>
  Effect.runPromise(
    Effect.scoped(Effect.gen(function* () { return yield* f(yield* Store) }).pipe(Effect.provide(Store.layer(path)), send ? Effect.provideService(Push, { send }) : (e) => e))
  )

test("D15: the chat owner's active phones get the notice, with the reason word only", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "push-")), "z.db")
  const chatId = await run(path, (r) => Effect.map(r.createChat({ projectId: null, agentIds: [], model: "m", ownerId: "ana", title: "Contrato secreto com Bia" }), (c) => c.id))
  const db = new Database(path)
  const add = db.query("INSERT INTO devices (id, person_id, name, kind, public_key, state, created_at, push_token) VALUES (?, ?, 'p', ?, 'k', ?, 0, ?)")
  add.run("d1", "ana", "phone", "active", "ExponentPushToken[ana1]")
  add.run("d2", "ana", "phone", "revoked", "ExponentPushToken[ana-old]")
  add.run("d3", "bia", "phone", "active", "ExponentPushToken[bia1]")
  add.run("d4", "ana", "phone", "active", null)
  db.close()
  const sent: unknown[][] = []
  await run(path, (r) => Effect.andThen(notifyPerson(r, chatId, "needs-you"), notifyPerson(r, chatId, "your-turn")), (m) => Effect.sync(() => void sent.push([...m])))
  expect(sent).toEqual([[{ to: "ExponentPushToken[ana1]", title: "Zorel", body: "Precisa de você" }], [{ to: "ExponentPushToken[ana1]", title: "Zorel", body: "Sua vez" }]])
  expect(JSON.stringify(sent)).not.toContain("Contrato")
})

test("no phone token: nothing is sent", async () => {
  let calls = 0
  await run(":memory:", (r) => Effect.flatMap(r.createChat({ projectId: null, agentIds: [], model: "m", ownerId: "ana", title: "t" }), (c) => notifyPerson(r, c.id, "needs-you")), () => Effect.sync(() => void calls++))
  expect(calls).toBe(0)
})

test("the owner's signed-in browsers hear it too, with the chat and how much waits; an address that is over is forgotten", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "push-")), "z.db")
  const make = (r: typeof Store.Service, ownerId: string) => Effect.map(r.createChat({ projectId: null, agentIds: [], model: "m", ownerId, title: "Contrato secreto" }), (c) => c.id)
  const [mine, hers] = await run(path, (r) => Effect.all([make(r, "ana"), make(r, "bia")]))
  const db = new Database(path)
  const device = db.query("INSERT INTO devices (id, person_id, name, kind, public_key, state, created_at, used_at, push_token) VALUES (?, ?, 'b', 'browser', '', ?, ?, ?, ?)")
  const now = Date.now()
  const hour = 3_600_000
  const token = (n: string) => JSON.stringify({ endpoint: `https://web.push.apple.com/${n}`, p256dh: "p", auth: "a" })
  device.run("b1", "ana", "active", now, now, token("ana"))
  device.run("b2", "ana", "active", now, now, token("old"))
  device.run("b3", "ana", "revoked", now, now, token("out"))
  device.run("b4", "bia", "active", now, now, token("bia"))
  device.run("b5", "ana", "active", now - 13 * hour, now - 13 * hour, token("idle")) // its session ran out: signed out
  device.run("b6", "ana", "active", now - 8 * 24 * hour, now, token("week"))
  db.run("PRAGMA ignore_check_constraints = ON") // a card with no turn: only whose chat it is in counts here
  const card = db.query("INSERT INTO approvals (id, chat_id, kind, tool, summary, args, created_at, expires_at) VALUES (?, ?, 'tool', 't', 's', '{}', 0, 1)")
  card.run("a1", mine!)
  card.run("a2", mine!)
  card.run("a3", hers!)
  const sent: Array<[string, unknown]> = []
  const send = (to: { endpoint: string }, text: string) => Effect.sync(() => (sent.push([to.endpoint, JSON.parse(text)]), to.endpoint.endsWith("old") ? ("gone" as const) : ("sent" as const)))
  await run(path, (r) => Effect.andThen(notifyPerson(r, mine!, "needs-you"), Effect.sleep(50)).pipe(Effect.provideService(WebPush, send)))
  expect(sent.sort()).toEqual([
    ["https://web.push.apple.com/ana", { reason: "needs-you", chatId: mine, waiting: 2 }],
    ["https://web.push.apple.com/old", { reason: "needs-you", chatId: mine, waiting: 2 }]
  ])
  expect((db.query("SELECT id FROM devices WHERE push_token IS NOT NULL ORDER BY id").all() as Array<{ id: string }>).map((d) => d.id)).toEqual(["b1", "b3", "b4", "b5", "b6"])
  db.close()
})
