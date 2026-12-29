// The artifact routes end to end through the real app (AppLive): the HttpApi group, the raw upload / bytes / thumb
// routes, Range, ETag and the safety headers. Its own server and data folder.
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
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-artifact-routes-")))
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
const upload = (body: BodyInit, name = "nota.txt", type = "text/plain") => api("/api/artifacts/upload", { method: "POST", body, headers: { "x-file-name": encodeURIComponent(name), "content-type": type } })

test("upload, list, bytes with Range and ETag, and the safety headers", async () => {
  const sent = await upload("0123456789")
  expect(sent.status).toBe(201)
  const meta = (await sent.json()) as { id: string; kind: string; currentVersion: number }
  expect([meta.kind, meta.currentVersion]).toEqual(["file", 1])
  expect(((await (await api("/api/artifacts")).json()) as Array<{ id: string }>).map((m) => m.id)).toContain(meta.id)

  const full = await api(`/api/artifacts/${meta.id}/bytes`)
  expect(full.status).toBe(200)
  expect(await full.text()).toBe("0123456789")
  expect(full.headers.get("x-content-type-options")).toBe("nosniff")
  expect(full.headers.get("content-security-policy")).toContain("sandbox")
  expect(full.headers.get("referrer-policy")).toBe("no-referrer")
  expect(full.headers.get("accept-ranges")).toBe("bytes")
  const etag = full.headers.get("etag")!
  expect(etag).toMatch(/^"[0-9a-f]{64}"$/)

  const part = await api(`/api/artifacts/${meta.id}/bytes`, { headers: { range: "bytes=2-4" } })
  expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([206, "bytes 2-4/10", "234"])
  const tail = await api(`/api/artifacts/${meta.id}/bytes`, { headers: { range: "bytes=-3" } })
  expect(await tail.text()).toBe("789")
  const beyond = await api(`/api/artifacts/${meta.id}/bytes`, { headers: { range: "bytes=50-" } })
  expect([beyond.status, beyond.headers.get("content-range")]).toEqual([416, "bytes */10"])
  expect((await api(`/api/artifacts/${meta.id}/bytes`, { headers: { "if-none-match": etag } })).status).toBe(304)
  expect((await api(`/api/artifacts/nothing/bytes`)).status).toBe(404)
})

test("an HTML upload is only ever a download, never a page", async () => {
  const meta = (await (await upload("<script>1</script>", "x.html", "text/html")).json()) as { id: string; kind: string }
  expect(meta.kind).toBe("html")
  const res = await api(`/api/artifacts/${meta.id}/bytes`)
  expect(res.headers.get("content-disposition")).toStartWith("attachment")
})

test("an empty upload is refused and leaves nothing behind", async () => {
  const before = ((await (await api("/api/artifacts")).json()) as unknown[]).length
  expect((await upload("")).status).toBe(400)
  expect(((await (await api("/api/artifacts")).json()) as unknown[]).length).toBe(before)
})

test("the group routes: create, get, versions, trash, restore, delete, share", async () => {
  const created = await api("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "document", title: "Plano" }) })
  expect(created.status).toBe(201)
  const meta = (await created.json()) as { id: string; access: string }
  expect(meta.access).toBe("edit")
  expect((await api(`/api/artifacts/${meta.id}`)).status).toBe(200)
  expect((await (await api(`/api/artifacts/${meta.id}/versions`)).json()) as unknown[]).toEqual([])
  expect((await api(`/api/artifacts/${meta.id}/trash`, { method: "POST" })).status).toBe(200)
  expect(((await (await api("/api/artifacts?trashed=1")).json()) as Array<{ id: string }>).map((m) => m.id)).toContain(meta.id)
  expect((await api(`/api/artifacts/${meta.id}/untrash`, { method: "POST" })).status).toBe(200)
  const put = (title: string) => api(`/api/artifacts/${meta.id}/title`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) })
  expect(((await (await put("Novo nome")).json()) as { title: string }).title).toBe("Novo nome")
  expect((await put("")).status).toBe(400)
  expect(((await (await api(`/api/artifacts/${meta.id}`)).json()) as { title: string }).title).toBe("Novo nome")
  const share = await api(`/api/artifacts/${meta.id}/share`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspace: "view", agents: "none", rows: [] }) })
  expect(share.status).toBe(200)
  expect(((await (await api(`/api/artifacts/${meta.id}/share`)).json()) as { workspace: string }).workspace).toBe("view")
  expect((await api(`/api/artifacts/${meta.id}`, { method: "DELETE" })).status).toBe(204)
  const gone = await api(`/api/artifacts/${meta.id}`)
  expect([gone.status, ((await gone.json()) as { _tag: string })._tag]).toEqual([404, "artifact.not_found"])
})

test("a table made with a locale starts with that language's column and view names", async () => {
  const created = await api("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "table", title: "Tabela", locale: "pt-BR" }) })
  expect(created.status).toBe(201)
  const meta = (await created.json()) as { id: string; currentVersion: number }
  expect(meta.currentVersion).toBe(1)
  const saved = (await (await api(`/api/artifacts/${meta.id}/bytes`)).json()) as { fields: Array<{ name: string }>; views: Array<{ name: string }> }
  expect(saved.fields.map((f) => f.name)).toEqual(["Título", "Situação", "Data"])
  expect(saved.views[0]!.name).toBe("Tabela")
  expect((await api("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "table", title: "T", locale: "xx" }) })).status).toBe(400)
})

test("a csv artifact reads as rows and opens as a new live sheet; other files are refused", async () => {
  const csv = (await (await upload("name,qty\nbolt,3\n", "stock.csv", "text/csv")).json()) as { id: string }
  const rows = (await (await api(`/api/artifacts/${csv.id}/sheet`)).json()) as { tabs: Array<{ rows: string[][] }> }
  expect(rows.tabs[0]!.rows).toEqual([["name", "qty"], ["bolt", "3"]])

  const made = await api(`/api/artifacts/${csv.id}/as-sheet`, { method: "POST" })
  expect(made.status).toBe(201)
  const sheet = (await made.json()) as { id: string; kind: string; title: string; currentVersion: number }
  expect([sheet.kind, sheet.title, sheet.currentVersion]).toEqual(["sheet", "stock", 1])
  const saved = JSON.parse(await (await api(`/api/artifacts/${sheet.id}/bytes`)).text()) as { format: string; values: { tabs: Array<{ rows: unknown[][] }> } }
  expect(saved.format).toBe("zorel-sheet")
  expect(saved.values.tabs[0]!.rows[1]!.slice(0, 2)).toEqual(["bolt", 3])

  // An old version of a live sheet is our JSON: the viewers read it through the same route (its cached values).
  const old = (await (await api(`/api/artifacts/${sheet.id}/sheet?v=1`)).json()) as { tabs: Array<{ rows: string[][] }> }
  expect(old.tabs[0]!.rows.slice(0, 2)).toEqual([["name", "qty"], ["bolt", "3"]])

  // It leaves as the files people exchange, from its live state.
  const out = await api(`/api/artifacts/${sheet.id}/export?format=csv`)
  expect([out.status, out.headers.get("content-type")]).toEqual([200, "text/csv; charset=utf-8"])
  expect((await out.text()).replace("\uFEFF", "")).toBe("name,qty\r\nbolt,3")
  const xlsx = new Uint8Array(await (await api(`/api/artifacts/${sheet.id}/export?format=xlsx&lang=pt-BR`)).arrayBuffer())
  const again = (await (await upload(xlsx as unknown as string, "back.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")).json()) as { id: string }
  expect((await api(`/api/artifacts/${again.id}/as-sheet`, { method: "POST" })).status).toBe(201)

  // Google Sheets asks the person to allow it first; other kinds have no such copy.
  const google = await api(`/api/artifacts/${sheet.id}/google-sheet`, { method: "POST" })
  expect([google.status, await google.json()]).toEqual([409, { reason: "connect" }])

  const note = (await (await upload("hello", "note.txt")).json()) as { id: string }
  expect((await api(`/api/artifacts/${note.id}/sheet`)).status).toBe(415)
  expect((await api(`/api/artifacts/${note.id}/export?format=csv`)).status).toBe(415)
  expect((await api("/api/artifacts/nothing/export?format=csv")).status).toBe(404)
  expect((await api(`/api/artifacts/${note.id}/google-sheet`, { method: "POST" })).status).toBe(415)
  expect((await api("/api/artifacts/nothing/google-sheet", { method: "POST" })).status).toBe(404)
  expect((await api(`/api/artifacts/${note.id}/as-sheet`, { method: "POST" })).status).toBe(415)
  expect((await api(`/api/artifacts/nothing/sheet`)).status).toBe(404)
})

test("folders: create, rename, file an artifact, filter the list, typed errors and delete into the parent", async () => {
  const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const made = await api("/api/artifact-folders", json("POST", { name: "Contratos", parentId: null }))
  expect(made.status).toBe(201)
  const top = (await made.json()) as { id: string; canManage: boolean }
  expect(top.canManage).toBe(true)
  const dup = await api("/api/artifact-folders", json("POST", { name: "contratos", parentId: null }))
  expect([dup.status, ((await dup.json()) as { _tag: string })._tag]).toEqual([409, "folder.name_taken"])
  expect((await api("/api/artifact-folders", json("POST", { name: "  ", parentId: null }))).status).toBe(400)
  expect((await api("/api/artifact-folders", json("POST", { name: "x".repeat(81), parentId: null }))).status).toBe(400)
  const sub = (await (await api("/api/artifact-folders", json("POST", { name: "2026", parentId: top.id }))).json()) as { id: string }
  const cycle = await api(`/api/artifact-folders/${top.id}/parent`, json("PUT", { parentId: sub.id }))
  expect([cycle.status, ((await cycle.json()) as { _tag: string })._tag]).toEqual([400, "folder.cycle"])
  expect(((await (await api(`/api/artifact-folders/${sub.id}/name`, json("PUT", { name: "2027" }))).json()) as { name: string }).name).toBe("2027")

  const doc = (await (await api("/api/artifacts", json("POST", { kind: "document", title: "Minuta", folderId: sub.id }))).json()) as { id: string; folderId?: string }
  expect(doc.folderId).toBe(sub.id)
  const inFolder = async (q: string) => ((await (await api(`/api/artifacts?${q}`)).json()) as Array<{ id: string }>).map((a) => a.id)
  expect(await inFolder(`folder=${sub.id}`)).toEqual([doc.id])
  expect(await inFolder("folder=root")).not.toContain(doc.id)
  expect(await inFolder("q=Minuta")).toContain(doc.id)
  expect((await api("/api/artifacts", json("POST", { kind: "document", title: "x", folderId: "nope" }))).status).toBe(404)

  const moved = (await (await api(`/api/artifacts/${doc.id}/folder`, json("PUT", { folderId: null }))).json()) as { folderId?: string }
  expect(moved.folderId).toBeUndefined()
  expect((await api(`/api/artifacts/${doc.id}/folder`, json("PUT", { folderId: "nope" }))).status).toBe(404)
  await api(`/api/artifacts/${doc.id}/folder`, json("PUT", { folderId: sub.id }))
  expect((await api(`/api/artifact-folders/${sub.id}`, { method: "DELETE" })).status).toBe(204)
  expect(((await (await api(`/api/artifacts/${doc.id}`)).json()) as { folderId?: string }).folderId).toBe(top.id) // it went to the deleted folder's parent
  expect((await api(`/api/artifact-folders/${sub.id}`, { method: "DELETE" })).status).toBe(404)
  expect(((await (await api("/api/artifact-folders")).json()) as Array<{ id: string }>).map((f) => f.id)).toEqual(expect.arrayContaining([top.id]))
})

test("folder sharing: create with rows, read and set the share, and a widening move is a 409 until confirmed", async () => {
  const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const shared = (await (await api("/api/artifact-folders", json("POST", { name: "Compartilhada", parentId: null, share: { workspace: "view", agents: "none", rows: [] } }))).json()) as { id: string; access: string }
  expect(shared.access).toBe("edit")
  const got = (await (await api(`/api/artifact-folders/${shared.id}/share`)).json()) as { workspace: string }
  expect(got.workspace).toBe("view")
  const set = await api(`/api/artifact-folders/${shared.id}/share`, json("PUT", { workspace: "none", agents: "none", rows: [] }))
  expect(((await set.json()) as { workspace: string }).workspace).toBe("none")
  await api(`/api/artifact-folders/${shared.id}/share`, json("PUT", { workspace: "view", agents: "none", rows: [] }))
  const doc = (await (await api("/api/artifacts", json("POST", { kind: "document", title: "Reservado" }))).json()) as { id: string }
  const refused = await api(`/api/artifacts/${doc.id}/folder`, json("PUT", { folderId: shared.id }))
  const body = (await refused.json()) as { _tag: string; gains: Array<{ subject: string }> }
  expect([refused.status, body._tag, body.gains.some((g) => g.subject === "workspace")]).toEqual([409, "folder.widens", true])
  expect((await api(`/api/artifacts/${doc.id}/folder`, json("PUT", { folderId: shared.id, confirm: true }))).status).toBe(200)
  const meta = (await (await api(`/api/artifacts/${doc.id}/share`)).json()) as { inherited?: Array<{ from: string }> }
  expect(meta.inherited?.some((g) => g.from === "Compartilhada")).toBe(true)
})

test("a picture uploaded for a board belongs to it: out of the library, follows the board to the trash, refused for a kind that owns nothing", async () => {
  const json = (method: string, body: unknown) => ({ method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const board = (await (await api("/api/artifacts", json("POST", { kind: "board", title: "Quadro dono" }))).json()) as { id: string }
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])
  const owned = await api(`/api/artifacts/upload?parent=${board.id}`, { method: "POST", body: png, headers: { "x-file-name": "colada.png", "content-type": "image/png" } })
  expect(owned.status).toBe(201)
  const picture = (await owned.json()) as { id: string }
  const ids = async (query = "") => ((await (await api(`/api/artifacts${query}`)).json()) as Array<{ id: string }>).map((a) => a.id)
  expect(await ids()).not.toContain(picture.id)
  expect(await ids("?owned=1")).toContain(picture.id)
  expect((await api(`/api/artifacts/${board.id}/trash`, { method: "POST" })).status).toBe(200)
  expect(await ids("?owned=1&trashed=1")).toContain(picture.id)
  const notBoard = (await (await api("/api/artifacts", json("POST", { kind: "table", title: "Tabela" }))).json()) as { id: string }
  expect((await api(`/api/artifacts/upload?parent=${notBoard.id}`, { method: "POST", body: png, headers: { "x-file-name": "x.png", "content-type": "image/png" } })).status).toBe(404)
})
