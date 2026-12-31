import { afterAll, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { McpServer } from "@zorel/contracts"
import { Effect, Fiber, type Scope } from "effect"
import { People } from "#server/access/access"
import { type Hub, makeHub, resultText } from "./tools"

// A service that rejects every credential, as a revoked token gets.
const refusing = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("unauthorized", { status: 401 }) })

// One that keeps sessions, as many do: `sessions` empties when it restarts, `down` fails what comes.
type Message = { id?: number; method: string }
const sessions = new Set<string>()
let down = false
let connected = 0
const service = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    if (down) return new Response("starting", { status: 503 })
    if (req.method !== "POST") return new Response(null, { status: 405 })
    const m = (await req.json()) as Message
    if (m.method === "initialize") {
      connected++
      const session = crypto.randomUUID()
      sessions.add(session)
      return Response.json({ jsonrpc: "2.0", id: m.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "s", version: "1" } } }, { headers: { "mcp-session-id": session } })
    }
    if (!sessions.has(req.headers.get("mcp-session-id") ?? "")) return new Response("session not found", { status: 404 })
    if (m.id === undefined) return new Response(null, { status: 202 })
    return Response.json({ jsonrpc: "2.0", id: m.id, result: { tools: [{ name: "get_it", inputSchema: { type: "object" } }] } })
  }
})

// A local server: a process that logs what it hears. Its tools answer, never answer, or end it.
const dir = mkdtempSync(join(tmpdir(), "zorel-hub-"))
const script = join(dir, "server.js")
writeFileSync(script, `
const { appendFileSync } = require("node:fs")
const [log, slow] = process.argv.slice(2)
const send = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n")
const on = {
  initialize: (m) => setTimeout(() => send(m.id, { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "s", version: "1" } }), Number(slow)),
  "tools/list": (m) => send(m.id, { tools: [{ name: "get_it", inputSchema: { type: "object" } }] }),
  "tools/call": (m) => ({ echo: () => send(m.id, { content: [{ type: "text", text: String(process.pid) }] }), hang: () => {}, end: () => process.exit(1) })[m.params.name]()
}
appendFileSync(log, "start " + process.pid + "\\n")
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  appendFileSync(log, m.method + "\\n")
  on[m.method]?.(m)
}).on("close", () => process.exit(0))
`)
afterAll(() => {
  void refusing.stop(true)
  void service.stop(true)
  rmSync(dir, { recursive: true, force: true })
})

const secrets = { get: () => undefined, set: () => Effect.void, fromEnv: () => false, names: () => [] }
const server = (id: string, url = `http://127.0.0.1:${refusing.port}/mcp`): McpServer => ({ id, projectId: null, ownerId: null, name: "x", command: "", args: [], url, envKeys: [], mode: "approve", auth: "none", enabled: true, createdAt: 0 })
const local = (id: string, slow = 0) => {
  const log = join(dir, `${id}.log`)
  writeFileSync(log, "")
  return { s: { ...server(id, ""), command: process.execPath, args: [script, log, String(slow)] }, heard: () => readFileSync(log, "utf8").trim().split("\n") }
}
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
const until = (what: () => boolean) => Effect.gen(function* () {
  while (!what()) yield* Effect.sleep("10 millis")
}).pipe(Effect.timeout("10 seconds"))
const hubTest = (name: string, body: (hub: Hub) => Effect.Effect<void, unknown, Scope.Scope>) =>
  test(name, () => Effect.runPromise(Effect.scoped(Effect.flatMap(makeHub(secrets), body))))

hubTest("a refused sign-in marks the server, and new credentials clear it", (hub) => Effect.gen(function* () {
  yield* Effect.flip(hub.tools(server("s1"), "local"))
  expect(hub.refused("s1", "local")).toBe(true)
  yield* hub.close("s1") // what changing the token or signing in again does
  expect(hub.refused("s1", "local")).toBe(false)
}))

hubTest("a server that's down isn't a refused sign-in", (hub) => Effect.gen(function* () {
  yield* Effect.flip(hub.tools(server("s2", "http://127.0.0.1:9/mcp"), "local"))
  expect(hub.refused("s2", "local")).toBe(false)
}))

hubTest("callers at once share one connection; one that leaves doesn't end it for the others", (hub) => Effect.gen(function* () {
  const { s, heard } = local("shared", 200)
  const leaves = yield* Effect.forkChild(hub.tools(s, "ana"))
  const stays = yield* Effect.forkChild(hub.tools(s, "bia"))
  yield* until(() => heard().includes("initialize"))
  yield* Fiber.interrupt(leaves)
  expect((yield* Fiber.join(stays)).map((t) => [t.name, t.cls])).toEqual([["get_it", "read"]])
  expect(heard().filter((l) => l.startsWith("start"))).toHaveLength(1)
  expect(hub.connected()).toEqual(["shared"])
}))

hubTest("a connection nobody waits for anymore stops, and its process with it", (hub) => Effect.gen(function* () {
  const { s, heard } = local("left", 60_000)
  const only = yield* Effect.forkChild(hub.tools(s, "ana"))
  yield* until(() => heard().includes("initialize"))
  yield* Fiber.interrupt(only)
  yield* until(() => !alive(Number(heard()[0]!.split(" ")[1])))
  expect(hub.connected()).toEqual([])
}))

hubTest("a failed attempt isn't remembered", (hub) => Effect.gen(function* () {
  down = true
  yield* Effect.flip(hub.tools(server("late", service.url.href), "local")).pipe(Effect.ensuring(Effect.sync(() => { down = false })))
  expect(yield* hub.tools(server("late", service.url.href), "local")).toHaveLength(1)
}))

hubTest("a local server that ends is started again by the next call", (hub) => Effect.gen(function* () {
  const { s } = local("ends")
  const first = resultText(yield* hub.call(s, "echo", {}, "local"))
  expect(hub.pidOf("ends")).toBe(Number(first))
  yield* Effect.flip(hub.call(s, "end", {}, "local"))
  yield* until(() => !hub.connected().length)
  expect(hub.pidOf("ends")).toBeUndefined()
  expect(resultText(yield* hub.call(s, "echo", {}, "local"))).not.toBe(first)
}))

hubTest("a service that restarted and forgot the session is connected to again", (hub) => Effect.gen(function* () {
  const s = server("restarted", service.url.href)
  yield* hub.tools(s, "local")
  const before = connected
  sessions.clear()
  expect(yield* hub.tools(s, "local")).toHaveLength(1)
  expect(connected).toBe(before + 1)
}))

hubTest("a caller that stops tells the server to stop the call", (hub) => Effect.gen(function* () {
  const { s, heard } = local("stopped")
  const call = yield* Effect.forkChild(hub.call(s, "hang", {}, "local"))
  yield* until(() => heard().includes("tools/call"))
  yield* Fiber.interrupt(call)
  yield* until(() => heard().includes("notifications/cancelled"))
  expect(hub.connected()).toEqual(["stopped"]) // the connection stays for the others
}))

hubTest("an edited server is reached as it is now, even by a turn that still holds the old one", (hub) => Effect.gen(function* () {
  yield* hub.tools(server("edited", service.url.href), "local")
  yield* Effect.flip(hub.tools(server("edited", "http://127.0.0.1:9/mcp"), "local"))
  yield* hub.close("edited")
  expect(hub.connected()).toEqual([])
}))

test("closing a server or the hub ends their processes", () => Effect.runPromise(Effect.gen(function* () {
  const [a, b] = [local("a").s, local("b").s]
  let pids: number[] = []
  yield* Effect.scoped(Effect.gen(function* () {
    const hub = yield* makeHub(secrets)
    yield* Effect.all([hub.tools(a, "local"), hub.tools(b, "local")], { concurrency: 2 })
    const [pa, pb] = [hub.pidOf("a")!, hub.pidOf("b")!]
    yield* hub.close("a")
    expect([alive(pa), alive(pb), hub.connected()]).toEqual([false, true, ["b"]])
    pids = [pa, pb]
  }))
  expect(pids.map(alive)).toEqual([false, false])
})))

test("a person's own command starts only while they are an admin; an address is anyone's", () => {
  const roles: Record<string, "admin" | "member"> = { ana: "admin", bia: "member" }
  const { s, heard } = local("own")
  const service1 = server("own-address", service.url.href)
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const hub = yield* makeHub(secrets)
    expect((yield* Effect.flip(hub.tools({ ...s, ownerId: "bia" }, "bia"))).message).toContain("Only an admin")
    expect((yield* Effect.flip(hub.call({ ...s, ownerId: "gone" }, "echo", {}, "gone"))).message).toContain("Only an admin")
    expect(heard()).toEqual([""]) // never started
    expect(yield* hub.tools({ ...service1, ownerId: "bia" }, "bia")).toHaveLength(1)
    expect(yield* hub.tools({ ...s, ownerId: "ana" }, "ana")).toHaveLength(1)
    roles.ana = "member"
    yield* Effect.flip(hub.call({ ...s, ownerId: "ana" }, "echo", {}, "ana")) // open already, and no longer an admin
  })).pipe(Effect.provideService(People, { exists: (id) => id in roles, role: (id) => roles[id] })))
})
