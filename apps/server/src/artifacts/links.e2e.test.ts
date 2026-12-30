// Public links and the storage admin routes end to end through the real app (AppLive). Its own server and data folder.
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
import { Store } from "../db"
import { Engines } from "../engines"
import { AppLive, SESSION } from "../main"
import { freePort } from "#server/workspace/preview"
import { Pricing } from "#server/accounts/pricing"
import { Runtime } from "../runtime"
import { Secrets } from "../secrets"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { serverReady } from "#server/fixtures/server-ready"
import { Connections } from "#server/connectors/connections"

const port = await freePort()
const base = `http://localhost:${port}`
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-artifact-links-")))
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
const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
const upload = async (text: string) => {
  const r = await api("/api/artifacts/upload", { method: "POST", body: text, headers: { "x-file-name": "nota.txt", "content-type": "text/plain" } })
  return ((await r.json()) as { id: string }).id
}

test("links are off until an admin allows them; a link opens with no session, with the safe headers, and a revoked one looks like a wrong one", async () => {
  const id = await upload("0123456789")
  expect((await api(`/api/artifacts/${id}/links`, json("POST", {}))).status).toBe(403)
  expect(((await (await api("/api/artifact-storage")).json()) as { active: string; publicLinks: boolean }).publicLinks).toBe(false)
  expect((await api("/api/artifact-storage/public-links", json("PUT", { enabled: true }))).status).toBe(200)

  const made = await api(`/api/artifacts/${id}/links`, json("POST", { version: 1 }))
  expect(made.status).toBe(201)
  const { link, token, path } = (await made.json()) as { link: { id: string; hasPassword: boolean }; token: string; path: string }
  expect(path).toBe(`/api/public/artifacts/${token}`)
  expect(JSON.stringify(await (await api(`/api/artifacts/${id}/links`)).json())).not.toContain(token) // listed without the token

  const open = await fetch(`${base}${path}`) // no session header
  expect(open.status).toBe(200)
  expect(await open.text()).toBe("0123456789")
  expect(open.headers.get("x-content-type-options")).toBe("nosniff")
  expect(open.headers.get("content-security-policy")).toContain("sandbox")
  expect(open.headers.get("set-cookie")).toBeNull()
  const range = await fetch(`${base}${path}`, { headers: { range: "bytes=2-4" } })
  expect([range.status, await range.text()]).toEqual([206, "234"])
  const listed = (await (await api(`/api/artifacts/${id}/links`)).json()) as Array<{ uses: number }>
  expect(listed[0]!.uses).toBe(2)

  expect((await api(`/api/artifact-links/${link.id}`, { method: "DELETE" })).status).toBe(204)
  const revoked = await fetch(`${base}${path}`)
  const garbage = await fetch(`${base}/api/public/artifacts/not-a-token`)
  expect([revoked.status, garbage.status]).toEqual([404, 404])
  expect(await revoked.text()).toBe(await garbage.text())
})

test("a password link asks for the password, and an admin turning links off closes every link", async () => {
  const id = await upload("secret")
  const { token } = (await (await api(`/api/artifacts/${id}/links`, json("POST", { password: "hunter22" }))).json()) as { token: string }
  const url = `${base}/api/public/artifacts/${token}`
  expect((await fetch(url)).status).toBe(401)
  expect((await fetch(url, { headers: { "x-zorel-link-password": "wrong-one" } })).status).toBe(401)
  expect(await (await fetch(url, { headers: { "x-zorel-link-password": "hunter22" } })).text()).toBe("secret")
  expect((await api("/api/artifact-storage/public-links", json("PUT", { enabled: false }))).status).toBe(200)
  expect((await fetch(url, { headers: { "x-zorel-link-password": "hunter22" } })).status).toBe(404)
})

test("a link needs a real expiry and password, and cannot name a version the artifact lacks", async () => {
  await api("/api/artifact-storage/public-links", json("PUT", { enabled: true }))
  const id = await upload("x")
  expect((await api(`/api/artifacts/${id}/links`, json("POST", { expiresAt: Date.now() - 1000 }))).status).toBe(400)
  expect((await api(`/api/artifacts/${id}/links`, json("POST", { password: "abc" }))).status).toBe(400)
  expect((await api(`/api/artifacts/${id}/links`, json("POST", { version: 9 }))).status).toBe(400)
  expect((await api(`/api/artifacts/nothing/links`, json("POST", {}))).status).toBe(404)
})

test("storage admin routes: status, S3 settings are checked, nothing is activated before a test", async () => {
  expect(((await (await api("/api/artifact-storage")).json()) as { active: string }).active).toBe("disk")
  expect((await api("/api/artifact-storage/s3", json("PUT", { endpoint: "nope", bucket: "b", accessKeyId: "a", secretAccessKey: "s" }))).status).toBe(400)
  expect((await api("/api/artifact-storage/s3", json("PUT", { endpoint: "nope" }))).status).toBe(400)
  expect((await api("/api/artifact-storage/activate", json("POST", { target: "s3" }))).status).toBe(400)
  expect(((await (await api("/api/artifact-storage/report")).json()) as { unavailable: string[] }).unavailable).toEqual([])
})

test("links-enabled is readable by any signed-in person and follows the admin switch", async () => {
  await api("/api/artifact-storage/public-links", json("PUT", { enabled: true }))
  expect(await (await api("/api/artifacts/links-enabled")).json()).toEqual({ enabled: true })
  await api("/api/artifact-storage/public-links", json("PUT", { enabled: false }))
  expect(await (await api("/api/artifacts/links-enabled")).json()).toEqual({ enabled: false })
  expect((await fetch(`${base}/api/artifacts/links-enabled`)).status).toBeGreaterThanOrEqual(400) // no session
})

test("wrong passwords are counted per link: past the limit even the right one waits (finding 4)", async () => {
  await api("/api/artifact-storage/public-links", json("PUT", { enabled: true }))
  const id = await upload("locked")
  const { token } = (await (await api(`/api/artifacts/${id}/links`, json("POST", { password: "hunter22" }))).json()) as { token: string }
  const url = `${base}/api/public/artifacts/${token}`
  const guess = (password: string) => fetch(url, { headers: { "x-zorel-link-password": password } }).then((r) => r.status)
  for (let i = 0; i < 10; i++) expect(await guess(`wrong-${i}`)).toBe(401)
  expect(await guess("hunter22")).toBe(429)
  expect(await guess("wrong-again")).toBe(429)
})

test("a link carries what the page needs, and opens the artifact's own pictures and no one else's", async () => {
  await api("/api/artifact-storage/public-links", json("PUT", { enabled: true }))
  const board = (await (await api("/api/artifacts", json("POST", { kind: "board", title: "Mapa da loja" }))).json()) as { id: string }
  const picture = async (query: string) =>
    ((await (await api(`/api/artifacts/upload${query}`, { method: "POST", body: "png", headers: { "x-file-name": "foto.png", "content-type": "image/png" } })).json()) as { id: string }).id
  const [own, other] = [await picture(`?parent=${board.id}`), await picture("")]
  const { path, link } = (await (await api(`/api/artifacts/${board.id}/links`, json("POST", { password: "hunter22" }))).json()) as { path: string; link: { id: string } }
  const get = (rest: string, password?: string) => fetch(`${base}${path}${rest}`, { headers: password ? { "x-zorel-link-password": password } : {} })
  const shown = (await (await api(`/api/artifacts/${other}/links`, json("POST", {}))).json()) as { path: string }
  const page = await fetch(`${base}${shown.path}`)
  expect([page.status, page.headers.get("x-zorel-kind"), decodeURIComponent(page.headers.get("x-zorel-title") ?? "")]).toEqual([200, "image", "foto.png"])
  expect(await (await get(`/parts/${own}`, "hunter22")).text()).toBe("png")
  expect([(await get(`/parts/${own}`)).status, (await get(`/parts/${other}`, "hunter22")).status, (await get(`/parts/${board.id}`, "hunter22")).status]).toEqual([401, 404, 404])
  // Asking what the link needs, with no password, is not a wrong guess.
  for (let i = 0; i < 12; i++) expect((await get("")).status).toBe(401)
  expect((await get(`/parts/${own}`, "hunter22")).status).toBe(200)
  await api(`/api/artifact-links/${link.id}`, { method: "DELETE" })
  expect((await get(`/parts/${own}`, "hunter22")).status).toBe(404)
})

test("a table file's rows open through its link", async () => {
  const id = ((await (await api("/api/artifacts/upload", { method: "POST", body: "a,b\n1,2\n", headers: { "x-file-name": "fretes.csv", "content-type": "text/csv" } })).json()) as { id: string }).id
  const { path } = (await (await api(`/api/artifacts/${id}/links`, json("POST", {}))).json()) as { path: string }
  expect(JSON.stringify(await (await fetch(`${base}${path}/sheet`)).json())).toContain('"1","2"')
  expect(((await (await api(`/api/artifacts/${id}/links`)).json()) as Array<{ uses: number }>)[0]!.uses).toBe(0)
})
