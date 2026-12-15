// Security audit 2026-12-07 (findings 1-2): the guard must decide on the path the router will run. Every route that is
// registered (the typed API and the raw ones, read from the router itself) is asked again as its case, `//`, %-encoded,
// trailing-slash and `;` variants, signed out, in server mode. Each must answer exactly as the canonical path does.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunHttpServer } from "@effect/platform-bun"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import * as FindMyWay from "effect/http/FindMyWay"
import { Accounts } from "./accounts.ts"
import { Audit } from "./audit.ts"
import { makeAuth, migrateAuth } from "./auth.ts"
import { BrowserService } from "./browser.ts"
import { DataDir, DbPath } from "./chat.ts"
import { Store } from "./db.ts"
import { Engines } from "./engines.ts"
import { AppLive } from "./main.ts"
import { Pricing } from "./pricing.ts"
import { freePort } from "./preview.ts"
import { Runtime } from "./runtime.ts"
import { Secrets } from "./secrets.ts"
import { serverModeFrom } from "./server-mode.ts"
import { serverRoutes } from "./server-routes.ts"
import { serverIdentity } from "./devices.ts"
import { Tools } from "./tools.ts"
import { Workspace } from "./workspace.ts"
import { Actor } from "./access.ts"

const port = await freePort()
const base = `http://localhost:${port}`
const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}` })!
const dir = mkdtempSync(join(tmpdir(), "zorel-variants-"))
const dbPath = join(dir, "zorel.db")
let stop = () => Promise.resolve()
const registered: Array<[string, string]> = []

beforeAll(async () => {
  // Record what the router is given (test only): the prototype of the router the server builds.
  const proto = Object.getPrototypeOf(FindMyWay.make()) as Record<string, (...args: unknown[]) => unknown>
  const [on, all] = [proto.on!, proto.all!]
  proto.on = function (this: unknown, method: unknown, path: unknown, ...rest: unknown[]) {
    registered.push([String(method), String(path)])
    return on.call(this, method, path, ...rest)
  }
  proto.all = function (this: unknown, path: unknown, ...rest: unknown[]) {
    for (const m of ["GET", "POST", "PUT", "PATCH", "DELETE"]) registered.push([m, String(path)])
    return all.call(this, path, ...rest)
  }
  const a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  const identity = await serverIdentity(undefined, async () => {})
  await migrateAuth(a)
  const store = Store.layer(dbPath)
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const NoEngines = Layer.succeed(Engines, { run: () => Stream.empty } as never)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(NoEngines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive(serverRoutes(mode, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  for (let i = 0; i < 500 && !failed && !(await fetch(`${base}/api/server`).catch(() => null)); i++) await Bun.sleep(20)
  proto.on = on
  proto.all = all
  if (failed) throw new Error(failed)
}, 20_000)
afterAll(() => stop())

const ask = async (method: string, path: string) =>
  (await fetch(`${base}${path}`, { method, redirect: "manual", headers: { origin: base }, ...(method === "GET" ? {} : { body: "{}" }) })).status

const variants = (path: string) => [
  path.toUpperCase(),
  `/${path}`,
  path.replace(/^\/api\//, "/api//"),
  path.replace(/^\/api/, "/%61pi"),
  path.replace(/^\/api\/([a-z])/, (_, c: string) => `/api/%${c.charCodeAt(0).toString(16)}`),
  `${path}/`,
  `${path};x=1`
]

test("every registered /api and /rpc route answers its path variants exactly as the canonical path (signed out)", async () => {
  const sample = (p: string) => p.replace(/\/\*$/, "").replace(/:[A-Za-z]+\??/g, "x1")
  const routes = [...new Set(registered.map(([m, p]) => `${m} ${sample(p)}`))].filter((r) => /^[A-Z]+ (\/api\/|\/rpc)/.test(r))
  expect(routes.length).toBeGreaterThan(100) // typed API and raw routes alike
  const differing: string[] = []
  for (const r of routes) {
    const [method, path] = r.split(" ") as [string, string]
    const canonical = await ask(method, path)
    for (const v of variants(path)) {
      const got = await ask(method, v)
      if (got !== canonical) differing.push(`${method} ${v}: ${got} (canonical ${path}: ${canonical})`)
    }
  }
  expect(differing).toEqual([])
}, 120_000)

test("a path the router would read differently from the guard is refused", async () => {
  for (const path of ["/api/%zz", "/api/chats/%00"]) expect([path, await ask("GET", path)]).toEqual([path, 400])
  expect(await ask("GET", "/api/chats")).toBe(401)
})
