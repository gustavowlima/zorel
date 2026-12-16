import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { Store } from "./db.ts"
import { notifyPerson, Push } from "./push.ts"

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
