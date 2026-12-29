// The phone link as part of the real app (AppLive): it starts once the store has its tables, Settings › Phone reads it,
// a paired phone reads the app through it, and it goes when the server stops. One that can't start leaves the server up.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { BunHttpServer } from "@effect/platform-bun"
import { p256 } from "@noble/curves/nist.js"
import { decodeResponse, encodeRequest } from "@zorel/contracts/relay-http"
import { startClaim, startHandshake } from "@zorel/contracts/seal"
import { SESSION_HEADER } from "@zorel/contracts/session"
import { Cause, Context, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Actor } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { Engines } from "#server/engines"
import { held } from "#server/fixtures/held"
import { AppLive, serveLocally, SESSION } from "#server/main"
import { freePort } from "#server/workspace/preview"
import { Pricing } from "#server/accounts/pricing"
import { Phones } from "./relay-start"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverReady } from "#server/fixtures/server-ready"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { Connections } from "#server/connectors/connections"

const port = await freePort()
const phonePort = await freePort()
const base = `http://localhost:${port}`
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-phone-link-")))
const dbPath = join(dir, "zorel.db")
const headers = { [SESSION_HEADER]: SESSION }
const options = { dbPath, dataDir: dir, serveLocal: serveLocally(port), localBase: `ws://127.0.0.1:${port}`, localHeaders: () => headers, port: phonePort }
let stop = () => Promise.resolve()

beforeAll(async () => {
  const secrets = Layer.provideMerge(Secrets.memory(), Store.layer(dbPath))
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(Layer.succeed(Engines, { run: () => Stream.empty } as never), Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive(undefined, Phones.layer(options)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  await serverReady(base, { paths: ["/api/phone/devices", "/api/chats"], headers, failed: () => failed })
}, 20_000)
afterAll(async () => {
  await stop()
  rmSync(dir, { recursive: true, force: true })
})

const post = async (url: string, body: Uint8Array) => new Uint8Array(await (await fetch(url, { method: "POST", body: new Uint8Array(body) })).arrayBuffer())

const linkOf = (o: typeof options) => Effect.map(Layer.build(Layer.provide(Phones.layer(o), Store.layer(":memory:"))), (made) => Context.get(made, Phones).link)

test("a phone pairs, reads the app sealed and is listed; a second link on the same port doesn't start and stops nothing; the port goes with the server", async () => {
  // A second server on this computer: its port is taken, so it has no link, and it is up all the same.
  const second = await held(linkOf(options))
  expect(second.value).toBeUndefined()
  await second.stop()

  // A link of its own on a free port, over the same data: where the invite comes from (the app prints it, once).
  const invites = await held(linkOf({ ...options, port: 0 }))
  const { code } = invites.value!.invite()
  const { serverId } = invites.value!
  await invites.stop()

  const url = `http://127.0.0.1:${phonePort}/s/${serverId}/msg`
  const deviceSecret = p256.utils.randomSecretKey()
  const claim = startClaim({ deviceId: "phone-1", deviceSecret, serverId })
  const claiming = claim.finish(await post(url, claim.bytes))!
  const body = new TextEncoder().encode(JSON.stringify({ code, name: "Phone", kind: "phone" }))
  expect(decodeResponse(claiming.open(await post(url, claiming.seal(encodeRequest({ method: "POST", path: "/relay/claim", headers: {}, body }))))!)?.status).toBe(201)
  const hello = startHandshake({ deviceId: "phone-1", deviceSecret, serverId })
  const channel = hello.finish(await post(url, hello.bytes))!
  const read = decodeResponse(channel.open(await post(url, channel.seal(encodeRequest({ method: "GET", path: "/api/chats", headers: {}, body: new Uint8Array() }))))!)
  expect(read?.status).toBe(200)
  expect(JSON.parse(new TextDecoder().decode(read!.body))).toEqual([])

  const listed = (await (await fetch(`${base}/api/phone/devices`, { headers })).json()) as { devices: Array<{ id: string }> }
  expect(listed.devices.map((d) => d.id)).toEqual(["phone-1"])

  await stop()
  expect(await fetch(url, { method: "POST" }).then(() => "answers", () => "gone")).toBe("gone")
}, 30_000)
