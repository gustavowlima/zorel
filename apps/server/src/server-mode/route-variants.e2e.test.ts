// Security audit 2026-12-07 (findings 1-2): the guard must decide on the path the router will run. Every route that is
// registered (the typed API and the raw ones, read from the router itself) is asked again as its case, `//`, %-encoded,
// trailing-slash and `;` variants, signed out, in server mode. Each must answer exactly as the canonical path does.
import { settledRoutes } from "#server/fixtures/route-recorder"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { BunHttpServer } from "@effect/platform-bun"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { makeAuth, migrateAuth } from "./auth"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { Engines } from "#server/engines"
import { AppLive } from "#server/main"
import { Pricing } from "#server/accounts/pricing"
import { freePort } from "#server/workspace/preview"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverModeFrom } from "./server-mode"
import { serverRoutes } from "./server-routes"
import { serverIdentity } from "#server/devices/devices"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { Actor } from "#server/access/access"
import { serverReady } from "#server/fixtures/server-ready"
import { Connections } from "#server/connectors/connections"

const port = await freePort()
const base = `http://localhost:${port}`
const mode = serverModeFrom({ ZOREL_SERVER: "1", ZOREL_PUBLIC_URL: base, ZOREL_LISTEN: `127.0.0.1:${port}` })!
const dir = mkdtempSync(join(tmpdir(), "zorel-variants-"))
const dbPath = join(dir, "zorel.db")
let stop = () => Promise.resolve()

beforeAll(async () => {
  const a = makeAuth({ dbPath, secret: "t".repeat(43), mode })
  const identity = await Effect.runPromise(serverIdentity(undefined, () => Effect.void))
  await Effect.runPromise(migrateAuth(a))
  const store = Store.layer(dbPath)
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const NoEngines = Layer.succeed(Engines, { run: () => Stream.empty } as never)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(NoEngines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive(serverRoutes(mode, a, identity)).pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port, hostname: "127.0.0.1" })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  await serverReady(base, { paths: ["/api/server"], failed: () => failed })
}, 20_000)
afterAll(() => stop())

const ask = async (method: string, path: string) =>
  (await fetch(`${base}${path}`, { method, redirect: "manual", headers: { origin: base }, ...(["POST", "PUT", "PATCH", "DELETE"].includes(method) ? { body: "{}" } : {}) })).status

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
  const registered = await settledRoutes()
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
