// Teaching a fact by hand (Memory › Facts) over the real route: whatever already holds its words, the answer is the fact
// as kept, never an error the screen can only call "couldn't do that".
import { BunHttpServer } from "@effect/platform-bun"
import type { Memory } from "@zorel/contracts"
import { SESSION_HEADER } from "@zorel/contracts/session"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { Cause, Context, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Accounts } from "#server/accounts/accounts"
import { Actor } from "#server/access/access"
import { Audit } from "#server/access/audit"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Connections } from "#server/connectors/connections"
import { Store } from "#server/db"
import { Engines } from "#server/engines"
import { AppLive, SESSION } from "#server/main"
import { freePort } from "#server/workspace/preview"
import { Pricing } from "#server/accounts/pricing"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverReady } from "#server/fixtures/server-ready"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"

const port = await freePort()
const base = `http://localhost:${port}`
let db: Context.Service.Shape<typeof Store>
let stop = () => Promise.resolve()

beforeAll(async () => {
  const store = Store.layer(":memory:").pipe(Layer.tap((c) => Effect.sync(() => { db = Context.get(c, Store) })))
  const engines = Layer.succeed(Engines, { run: () => Stream.empty } as never)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(engines, Tools.layer), Layer.provideMerge(Secrets.memory(), store)), DataDir.layer(mkdtempSync(join(tmpdir(), "zorel-teach-"))), DbPath.layer(":memory:"))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(AppLive().pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port })))).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  await serverReady(base, { paths: ["/api/models"], failed: () => failed })
}, 20_000)
afterAll(() => stop())

const teach = async (text: string, scope = "user") => {
  const r = await fetch(`${base}/api/memories`, { method: "POST", headers: { "content-type": "application/json", [SESSION_HEADER]: SESSION }, body: JSON.stringify({ scope, kind: "fact", title: "", text }) })
  return { status: r.status, body: (await r.json().catch(() => null)) as (Memory & { _tag?: string }) | null }
}
const held = (input: Partial<Parameters<typeof db.addMemory>[0]>) =>
  Effect.runPromise(db.addMemory({ scope: "user", text: "", state: "active", origin: "auto", chatId: null, ...input })).then((m) => m!)

test("a new word is kept", async () => {
  expect(await teach("Teste")).toMatchObject({ status: 200, body: { text: "Teste", state: "active", origin: "manual" } })
})

test("taught again in other small words: the fact already kept answers", async () => {
  const kept = await held({ text: "Prefere café" })
  expect(await teach("prefere cafe!")).toMatchObject({ status: 200, body: { id: kept.id, state: "active" } })
})

test("taught after it was forgotten, in other small words: it is back", async () => {
  const kept = await held({ text: "mora em recife", state: "forgotten" })
  expect(await teach("Mora em Recife.")).toMatchObject({ status: 200, body: { id: kept.id, state: "active" } })
})

test("taught while the same words wait for review: they are kept", async () => {
  const kept = await held({ text: "gosta de chá", state: "pending" })
  expect(await teach("Gosta de chá.")).toMatchObject({ status: 200, body: { id: kept.id, state: "active" } })
})

test("taught in the exact words of a skill: refused as a conflict, not a crash", async () => {
  await held({ kind: "skill", title: "Testes", text: "rode os testes" })
  expect(await teach("Rode os testes")).toMatchObject({ status: 409, body: { _tag: "Conflict" } })
})

test("taught to an owner that is gone: refused with the tag the screen explains", async () => {
  expect(await teach("Fala pouco", "agent:gone")).toMatchObject({ status: 400, body: { _tag: "BadRequest" } })
})
