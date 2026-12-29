// The live socket end to end through the real app (AppLive): two real sockets of the real client converge, an unknown
// artifact is a 404 before any upgrade. Its own server and data folder.
import { afterAll, beforeAll, expect, setSystemTime, test } from "bun:test"
import { joinRoom, type LiveBridge } from "../../../../packages/client/src/live"
import { emptyBoard } from "@zorel/board-core"
import { elementsOf, readBoard, writeBoard } from "@zorel/board-core/yjs"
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
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-live-routes-")))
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

// The client's bridge over a Bun WebSocket (it takes the session header; a browser sends the cookie instead).
const bridge: LiveBridge = {
  open: (path, onEvent) => {
    const ws = new WebSocket(`ws://localhost:${port}${path}`, { headers: { [SESSION_HEADER]: SESSION } } as never)
    ws.binaryType = "arraybuffer"
    ws.onopen = () => onEvent({ kind: "open" })
    ws.onmessage = ({ data }) => onEvent({ kind: "binary", bytes: new Uint8Array(data as ArrayBuffer) })
    ws.onclose = (e) => onEvent({ kind: "close", code: e.code })
    return { send: (b) => ws.send(b as Uint8Array<ArrayBuffer>), close: () => ws.close() }
  }
}
const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await Bun.sleep(10)
  expect(ok(), what).toBe(true)
}

test("two sockets of one artifact converge over the real route; an unknown artifact is a 404", async () => {
  expect((await api("/api/live/nope")).status).toBe(404)
  const made = await api("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "document", title: "Plano" }) })
  const { id } = (await made.json()) as { id: string }
  const open = () => joinRoom(id, { open: (_p, e) => bridge.open(`/api/live/${id}`, e) })
  const a = open()
  const b = open()
  await until(() => a.status() === "open" && b.status() === "open" && a.writable() && b.writable(), "both open and writable")
  a.doc.getText("t").insert(0, "hello")
  await until(() => b.doc.getText("t").toString() === "hello", "b gets the text")
  b.doc.getText("t").insert(5, "!")
  await until(() => a.doc.getText("t").toString() === "hello!", "a gets the answer")
  a.destroy()
  b.destroy()
})

test("the first edits of a new artifact are version 2: version 1 is the empty start", async () => {
  const made = await api("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "document", title: "Versões" }) })
  const { id } = (await made.json()) as { id: string }
  const a = joinRoom(id, { open: (_p, e) => bridge.open(`/api/live/${id}`, e) })
  await until(() => a.status() === "open" && a.writable(), "open and writable")
  a.doc.getText("t").insert(0, "x")
  await Bun.sleep(100)
  a.destroy() // the last socket leaving cuts the version
  let versions: { n: number }[] = []
  for (let i = 0; i < 100 && versions.length < 2; i++) {
    await Bun.sleep(30)
    versions = (await (await api(`/api/artifacts/${id}/versions`)).json()) as { n: number }[]
  }
  expect(versions.map((v) => v.n).sort()).toEqual([1, 2])
})

test("a copy opens with the content it was made from, and the first edit keeps it", async () => {
  const json = { "content-type": "application/json" }
  const made = await api("/api/artifacts", { method: "POST", headers: json, body: JSON.stringify({ kind: "board", title: "Quadro" }) })
  const { id } = (await made.json()) as { id: string }
  const open = (at: string) => joinRoom(at, { open: (_p, e) => bridge.open(`/api/live/${at}`, e) })
  const a = open(id)
  await until(() => a.status() === "open" && a.writable(), "open and writable")
  const note = { id: "n1", type: "note", x: 0, y: 0, w: 100, h: 100, rotation: 0, frameId: null, style: { color: "default" }, text: "hello" }
  writeBoard(a.doc, emptyBoard(), { ...emptyBoard(), elements: [note as never] }, "test")
  await Bun.sleep(100)
  a.destroy()
  let n = 0
  for (let i = 0; i < 100 && n < 2; i++) {
    await Bun.sleep(30)
    n = ((await (await api(`/api/artifacts/${id}`)).json()) as { currentVersion: number }).currentVersion
  }
  const copy = (await (await api(`/api/artifacts/${id}/versions/${n}/copy`, { method: "POST", headers: json, body: "{}" })).json()) as { id: string }
  const b = open(copy.id)
  await until(() => elementsOf(b.doc).size === 1, "the copy has the note")
  expect(readBoard(b.doc).elements[0]).toMatchObject({ id: "n1", text: "hello" })
  b.destroy()
  const again = open(copy.id) // the live state was stored once, not added twice
  await until(() => again.status() === "open" && elementsOf(again.doc).size === 1, "still one note")
  again.destroy()
})

test("restoring a version keeps what was typed since the last one in the history", async () => {
  const made = await api("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "board", title: "Restaurar" }) })
  const { id } = (await made.json()) as { id: string }
  const versions = async () => (await (await api(`/api/artifacts/${id}/versions`)).json()) as Array<{ n: number }>
  const open = () => joinRoom(id, { open: (_p, e) => bridge.open(`/api/live/${id}`, e) })
  const a = open()
  const watcher = open()
  await until(() => a.status() === "open" && a.writable() && watcher.status() === "open", "open and writable")
  const note = { id: "n1", type: "note", x: 0, y: 0, w: 100, h: 100, rotation: 0, frameId: null, style: { color: "default" }, text: "typed just before the restore" }
  writeBoard(a.doc, emptyBoard(), { ...emptyBoard(), elements: [note as never] }, "test")
  await until(() => elementsOf(watcher.doc).size === 1, "the server has it")
  // Nothing is saved yet: the idle cut waits for a quiet spell. There is no version 1 either until the restore saves one.
  expect(await versions()).toEqual([])
  expect((await api(`/api/artifacts/${id}/versions/1/restore`, { method: "POST" })).status).toBe(200)
  const texts = await Promise.all((await versions()).map(async (v) => (await api(`/api/artifacts/${id}/bytes?v=${v.n}`)).text()))
  expect(texts.some((t) => t.includes("typed just before the restore"))).toBe(true)
  a.destroy()
  watcher.destroy()
})

test("live cuts by one person in the same 5 minutes keep only the newest; the next window starts a new one", async () => {
  const made = await api("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "board", title: "Pausas" }) })
  const { id } = (await made.json()) as { id: string }
  const versions = async () => ((await (await api(`/api/artifacts/${id}/versions`)).json()) as Array<{ n: number }>).map((v) => v.n)
  // Each round writes and leaves: the last socket leaving cuts a version.
  const edit = async (text: string, newest: number) => {
    const a = joinRoom(id, { open: (_p, e) => bridge.open(`/api/live/${id}`, e) })
    await until(() => a.status() === "open" && a.writable(), "open and writable")
    const note = { id: text, type: "note", x: 0, y: 0, w: 100, h: 100, rotation: 0, frameId: null, style: { color: "default" }, text }
    writeBoard(a.doc, readBoard(a.doc), { ...readBoard(a.doc), elements: [note as never] }, "test")
    await Bun.sleep(100)
    a.destroy()
    for (let i = 0; i < 200 && (await versions())[0] !== newest; i++) await Bun.sleep(20)
    await Bun.sleep(100) // the drop comes after the new one is saved
  }
  try {
    setSystemTime(new Date("2030-01-01T12:01:00Z"))
    await edit("one", 2)
    await edit("two", 3)
    expect(await versions()).toEqual([3, 1])
    setSystemTime(new Date("2030-01-01T12:06:00Z"))
    await edit("three", 4)
    expect(await versions()).toEqual([4, 3, 1])
  } finally {
    setSystemTime()
  }
})
