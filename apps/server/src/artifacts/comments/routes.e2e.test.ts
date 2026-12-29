// The comment routes end to end through the real app (AppLive): status codes and error bodies, a denied or missing artifact is one 404,
// invented anchors, a mention without access, the rate limit, the inbox. One signed-in person here (the local owner); the levels
// (view, comment, edit) are covered in service.test.ts against the real service.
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
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-comments-routes-")))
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
const send = (method: string, path: string, body?: unknown) => api(path, { method, headers: json, ...(body !== undefined && { body: JSON.stringify(body) }) })
const make = async (kind: string) => ((await (await send("POST", "/api/artifacts", { kind, title: "T" })).json()) as { id: string }).id
const el = (id = "e1") => ({ kind: "board", v: 1, element: id })
type Thread = { id: string; status: string; count: number; rev: number; comments: Array<{ id: string; body: string }> }
const start = async (a: string, body = "hello", anchor: unknown = el()) => (await (await send("POST", `/api/artifacts/${a}/threads`, { anchor, body })).json()) as Thread

test("start, list, reply, edit, resolve, reopen, delete over HTTP", async () => {
  const a = await make("board")
  const res = await send("POST", `/api/artifacts/${a}/threads`, { anchor: el(), body: "hello" })
  expect(res.status).toBe(200)
  const t = (await res.json()) as Thread
  expect([t.status, t.count, t.rev]).toEqual(["open", 1, 1])
  const listed = (await (await api(`/api/artifacts/${a}/threads`)).json()) as { threads: Thread[] }
  expect(listed.threads.map((x) => x.id)).toEqual([t.id])
  const reply = (await (await send("POST", `/api/artifacts/${a}/threads/${t.id}/comments`, { body: "reply" })).json()) as Thread
  expect(reply.count).toBe(2)
  const edited = (await (await send("PATCH", `/api/artifacts/${a}/threads/${t.id}/comments/${reply.comments[1]!.id}`, { body: "reply!" })).json()) as Thread
  expect(edited.comments[1]!.body).toBe("reply!")
  expect(((await (await send("POST", `/api/artifacts/${a}/threads/${t.id}/resolve`)).json()) as Thread).status).toBe("resolved")
  expect(((await (await api(`/api/artifacts/${a}/threads?status=open`)).json()) as { threads: unknown[] }).threads).toEqual([])
  expect(((await (await api(`/api/artifacts/${a}/threads?status=resolved`)).json()) as { threads: unknown[] }).threads).toHaveLength(1)
  expect(((await (await send("POST", `/api/artifacts/${a}/threads/${t.id}/reopen`)).json()) as Thread).status).toBe("open")
  const orphan = (await (await send("PUT", `/api/artifacts/${a}/threads/${t.id}/orphan`, { orphaned: true })).json()) as { orphaned: boolean }
  expect(orphan.orphaned).toBe(true)
  const del = await send("DELETE", `/api/artifacts/${a}/threads/${t.id}/comments/${t.comments[0]!.id}`)
  expect(((await del.json()) as { thread: Thread }).thread.count).toBe(1)
  const last = await send("DELETE", `/api/artifacts/${a}/threads/${t.id}/comments/${reply.comments[1]!.id}`)
  expect(await last.json()).toEqual({ thread: null })
  expect(((await (await api(`/api/artifacts/${a}/threads`)).json()) as { threads: unknown[] }).threads).toEqual([])
})

test("a missing artifact or thread is one 404 with one body; a bad request is 400 with a code", async () => {
  const a = await make("board")
  const t = await start(a)
  const missing = await send("POST", "/api/artifacts/nothing/threads", { anchor: el(), body: "x" })
  expect(missing.status).toBe(404)
  const body = await missing.json()
  expect(body).toMatchObject({ error: "not_found" })
  for (const [m, path, payload] of [["GET", "/api/artifacts/nothing/threads"], ["POST", `/api/artifacts/${a}/threads/nope/comments`, { body: "x" }], ["POST", `/api/artifacts/nothing/threads/${t.id}/resolve`], ["PATCH", `/api/artifacts/${a}/threads/${t.id}/comments/nope`, { body: "x" }]] as const) {
    const r = await send(m, path, payload)
    expect([m, path, r.status, ((await r.json()) as { message: string }).message]).toEqual([m, path, 404, (body as { message: string }).message])
  }
  const bad = async (payload: unknown) => {
    const r = await send("POST", `/api/artifacts/${a}/threads`, payload)
    return [r.status, ((await r.json()) as { error: string }).error]
  }
  expect(await bad({ body: "x" })).toEqual([400, "bad_request"])
  expect(await bad({ anchor: { kind: "nope" }, body: "x" })).toEqual([400, "bad_request"])
  expect(await bad({ anchor: el(), body: "" })).toEqual([400, "body_invalid"])
  expect(await bad({ anchor: el(), body: "x".repeat(4001) })).toEqual([400, "body_invalid"])
  expect(await bad({ anchor: { kind: "board", v: 1 }, body: "x" })).toEqual([400, "anchor_invalid"])
  expect(await bad({ anchor: { kind: "document", v: 1, block: "b1" }, body: "x" })).toEqual([400, "anchor_invalid"]) // not this artifact's kind
  expect(await bad({ anchor: { kind: "sheet", v: 1, tab: "t", row: "r", col: "c" }, body: "x" })).toEqual([400, "anchor_invalid"])
  expect((await api(`/api/artifacts/${a}/threads?status=weird`)).status).toBe(400)
  expect((await api(`/api/artifacts/${a}/threads?since=x`)).status).toBe(400)
  expect((await api(`/api/artifacts/${a}/threads`, { method: "POST", headers: json, body: "not json" })).status).toBe(400)
  const doc = await make("document")
  const invented = await send("POST", `/api/artifacts/${doc}/threads`, { anchor: { kind: "document", v: 1, range: { start: "AAAA", end: "AAAA" } }, body: "x" })
  expect([invented.status, ((await invented.json()) as { error: string }).error]).toEqual([400, "anchor_invalid"])
  const sheet = await make("sheet")
  const cell = await send("POST", `/api/artifacts/${sheet}/threads`, { anchor: { kind: "sheet", v: 1, tab: "t", row: "r", col: "c" }, body: "x" })
  expect(cell.status).toBe(200)
  const half = await send("POST", `/api/artifacts/${sheet}/threads`, { anchor: { kind: "sheet", v: 1, tab: "t", row: "r", col: "c", rowEnd: "r2" }, body: "x" })
  expect([half.status, ((await half.json()) as { error: string }).error]).toEqual([400, "anchor_invalid"])
})

test("a mention of someone who cannot open the artifact is refused with their names and nothing is stored", async () => {
  const a = await make("board")
  const r = await send("POST", `/api/artifacts/${a}/threads`, { anchor: el(), body: "hi @[person:stranger]" })
  expect(r.status).toBe(400)
  expect(await r.json()).toMatchObject({ error: "mention_no_access", mentions: [{ kind: "person", id: "stranger" }] })
  expect(((await (await api(`/api/artifacts/${a}/threads`)).json()) as { threads: unknown[] }).threads).toEqual([])
})

test("the inbox lists and marks read", async () => {
  const res = await api("/api/comments/inbox")
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ entries: [] })
  expect((await send("POST", "/api/comments/inbox/read", {})).status).toBe(200)
  expect((await send("POST", "/api/comments/inbox/read", { comments: "x" })).status).toBe(400)
})

test("writes are rate limited per person: 429 with its code", async () => {
  const a = await make("board")
  const codes: number[] = []
  for (let i = 0; i < 62; i++) codes.push((await send("POST", `/api/artifacts/${a}/threads`, { anchor: el(`p${i}`), body: "x" })).status)
  expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true)
  expect(codes.at(-1)).toBe(429)
  const r = await send("POST", `/api/artifacts/${a}/threads`, { anchor: el("again"), body: "x" })
  expect(await r.json()).toMatchObject({ error: "rate_limited" })
  expect(((await (await api(`/api/artifacts/${a}/threads`)).json()) as { threads: unknown[] }).threads.length).toBeLessThanOrEqual(60)
})

test("signed out, every comment route is refused", async () => {
  for (const [m, p] of [["GET", "/api/artifacts/x/threads"], ["POST", "/api/artifacts/x/threads"], ["GET", "/api/comments/inbox"]] as const) {
    expect([m, p, (await fetch(`${base}${p}`, { method: m })).status < 400]).toEqual([m, p, false])
  }
})
