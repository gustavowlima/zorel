// The references routes end to end through the real app (AppLive): resolve, preview (headers, ETag, 304, width, bad input) and used-in.
// One signed-in person here (the local owner); who may NOT read a source is covered in refs.access.test.ts against the real service.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { BunHttpServer } from "@effect/platform-bun"
import { SESSION_HEADER } from "@zorel/contracts/session"
import { Cause, Effect, Fiber, Layer, Stream } from "effect"
import { HttpRouter } from "effect/http"
import { mkdtempSync, realpathSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Actor } from "#server/access/access"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "../../db"
import { Engines } from "../../engines"
import { AppLive, SESSION } from "../../main"
import { freePort } from "#server/workspace/preview"
import { Pricing } from "#server/accounts/pricing"
import { Runtime } from "../../runtime"
import { Secrets } from "../../secrets"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { serverReady } from "#server/fixtures/server-ready"
import { Connections } from "#server/connectors/connections"

const port = await freePort()
const base = `http://localhost:${port}`
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-refs-routes-")))
let stop = () => Promise.resolve()

beforeAll(async () => {
  const store = Store.layer(":memory:")
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(Layer.succeed(Engines, { run: () => Stream.empty } as never), Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(":memory:"))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive().pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port })))
  let failed = ""
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => (failed = Cause.pretty(c))))))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined)
  await serverReady(base, { paths: ["/api/artifacts", "POST /api/artifacts/upload"], headers: { [SESSION_HEADER]: SESSION }, failed: () => failed })
}, 20_000)
afterAll(async () => {
  await stop()
  rmSync(dir, { recursive: true, force: true })
})

const api = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { [SESSION_HEADER]: SESSION, ...init.headers } })
const json = { "content-type": "application/json" }
const resolve = (refs: unknown) => api("/api/refs/resolve", { method: "POST", headers: json, body: JSON.stringify({ refs }) })
const make = async (kind: string, title: string) => ((await (await api("/api/artifacts", { method: "POST", headers: json, body: JSON.stringify({ kind, title }) })).json()) as { id: string }).id
const csv = async () =>
  ((await (await api("/api/artifacts/upload", { method: "POST", body: "a,b\n1,2\n", headers: { "x-file-name": "t.csv", "content-type": "text/csv" } })).json()) as { id: string }).id

type Answer = { refs: Array<{ state: string; title?: string; version?: number; etag?: string; preview?: { url: string; w: number; h: number }; inTrash?: boolean }> }

test("resolve: states in order, a preview url that works, a bad body is 400", async () => {
  const doc = await make("document", "Plan")
  const file = await csv()
  const res = await resolve([{ artifact: doc, mode: "card" }, { artifact: "nothing", mode: "card" }, { artifact: doc, mode: "live", origin: "https://other.example" }, { artifact: file, mode: "card" }, { artifact: doc, mode: "card", v: 5 }])
  expect(res.status).toBe(200)
  const out = ((await res.json()) as Answer).refs
  expect(out.map((r) => r.state)).toEqual(["ok", "not_found", "unsupported_origin", "ok", "not_found"])
  expect(out[0]).toMatchObject({ title: "Plan", version: 0 })
  const img = await api(out[0]!.preview!.url)
  expect([img.status, img.headers.get("content-type")]).toEqual([200, "image/svg+xml"])
  expect((await resolve([{ artifact: "x" }])).status).toBe(400)
  expect((await api("/api/refs/resolve", { method: "POST", headers: json, body: "not json" })).status).toBe(400)
  expect((await resolve(Array.from({ length: 51 }, () => ({ artifact: doc, mode: "card" })))).status).toBe(400)
  expect(((await (await resolve([])).json()) as Answer).refs).toEqual([])
})

test("preview: svg with safe headers, ETag and 304, width clamped, a card for other kinds", async () => {
  const doc = await make("document", "Plan")
  const res = await api(`/api/artifacts/${doc}/preview?w=480`)
  expect(res.status).toBe(200)
  expect(res.headers.get("content-type")).toBe("image/svg+xml")
  expect(res.headers.get("cache-control")).toContain("private")
  expect(res.headers.get("x-content-type-options")).toBe("nosniff")
  expect(res.headers.get("content-security-policy")).toContain("sandbox")
  const etag = res.headers.get("etag")!
  expect(etag).toMatch(/^"[0-9a-f]{24}-480"$/)
  const svg = await res.text()
  expect(svg).toStartWith("<svg")
  const again = await api(`/api/artifacts/${doc}/preview?w=480`)
  expect([again.headers.get("etag"), await again.text()]).toEqual([etag, svg])
  expect((await api(`/api/artifacts/${doc}/preview?w=480`, { headers: { "if-none-match": etag } })).status).toBe(304)
  expect((await api(`/api/artifacts/${doc}/preview?w=480`, { headers: { "if-none-match": '"other"' } })).status).toBe(200)
  expect((await api(`/api/artifacts/${doc}/preview?w=5`)).headers.get("etag")).toEndWith('-96"')
  expect((await api(`/api/artifacts/${doc}/preview?w=99999`)).headers.get("etag")).toEndWith('-1200"')
  expect((await api(`/api/artifacts/${doc}/preview`)).headers.get("etag")).toEndWith('-480"')
  const card = await (await api(`/api/artifacts/${await csv()}/preview`)).text()
  expect(card).toContain("t.csv")
})

test("preview: a bare 404 for a missing artifact, a version or a target that is not there, and a trashed one; 400 for a malformed query", async () => {
  const doc = await make("document", "Plan")
  for (const path of [`/api/artifacts/nothing/preview`, `/api/artifacts/${doc}/preview?v=3`, `/api/artifacts/${doc}/preview?target=page:nope`, `/api/artifacts/${doc}/preview?target=section:s4`]) {
    const res = await api(path)
    expect([path, res.status, (await res.text()).length]).toEqual([path, 404, 0])
  }
  for (const q of ["target=junk", "target=bogus:1", "target=page:", "v=abc", "v=1.5"]) expect([q, (await api(`/api/artifacts/${doc}/preview?${q}`)).status]).toEqual([q, 400])
  await api(`/api/artifacts/${doc}/trash`, { method: "POST" })
  expect((await api(`/api/artifacts/${doc}/preview`)).status).toBe(404)
  const [r] = ((await (await resolve([{ artifact: doc, mode: "card" }])).json()) as Answer).refs
  expect([r!.state, r!.inTrash]).toEqual(["not_found", true])
})

test("used-in: an empty list for a source nobody embeds, a bare 404 for one that is not there", async () => {
  const doc = await make("document", "Plan")
  const res = await api(`/api/artifacts/${doc}/used-in`)
  expect([res.status, await res.json()]).toEqual([200, []])
  expect((await api(`/api/artifacts/nothing/used-in`)).status).toBe(404)
})
