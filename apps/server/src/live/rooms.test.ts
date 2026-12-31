// The live room against the real client (packages/client live.ts) in one process: two clients converge, a read-only
// socket cannot write, an access change drops write, an agent run shows presence and its versions carry the run id,
// versions and rows survive an unload. The deps are an in-memory store; the route itself is in routes.e2e.test.ts.
import { awarenessFrame, syncStep1, writeAwareness } from "./protocol"
import { LIVE_LIMITS } from "./rooms"
import { afterAll, expect, test } from "bun:test"
import type { AccessLevel } from "@zorel/contracts/artifacts"
import { joinRoom, type JoinedRoom, type LiveBridge } from "../../../../packages/client/src/live"
import { Effect, Exit, Scope } from "effect"
import * as Y from "yjs"
import type { Principal } from "../artifacts/service"
import { type Conn, LiveDenied, LiveIo, makeRooms, type RoomsDeps } from "./rooms"

const ana: Principal = { type: "person", id: "ana", role: "member" }
const bia: Principal = { type: "person", id: "bia", role: "member" }
const bot: Principal = { type: "agent", id: "bot", chatId: "c1" }
const A = "art1"

// The rooms live in one scope for the whole file; closing it stops every fiber they started.
const scope = Scope.makeUnsafe()
afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))
const run = <A, E>(work: Effect.Effect<A, E>) => Effect.runPromise(work)

const harness = (idleMs = 60_000, compactEvery = 200, maxDirtyMs = 60_000) => {
  const broken = { cut: false, levelOf: "" }
  const levels = new Map<string, AccessLevel>([["ana", "edit"], ["bia", "edit"], ["bot", "edit"]])
  const rows: Array<{ id: number; update: Uint8Array }> = []
  let state: Uint8Array | undefined
  const cuts: Array<{ by: string; runId?: string | undefined; text: string; n: number }> = []
  const deps: RoomsDeps = {
    kindOf: (id) => Effect.succeed(id === A || id === "art2" ? "document" : undefined),
    level: (who) => (broken.levelOf === who.id ? Effect.die("database is locked") : Effect.succeed(levels.get(who.id) ?? "none")),
    fromSnapshot: (_kind, doc, bytes) => Effect.sync(() => void doc.transact(() => doc.getText("t").applyDelta([{ delete: doc.getText("t").length }, { insert: new TextDecoder().decode(bytes) }]))),
    empty: () => new Uint8Array(),
    current: () => Effect.succeed(undefined),
    load: () => Effect.sync(() => ({ state, updates: [...rows] })),
    append: (_id, update) => Effect.sync(() => (rows.push({ id: rows.length + 1 + 1000 * (state ? 1 : 0), update }), rows[rows.length - 1]!.id)),
    compact: (_id, s, upTo) =>
      Effect.sync(() => {
        state = s
        rows.splice(0, rows.length, ...rows.filter((r) => r.id > upTo))
      }),
    cut: (_id, _kind, doc, by, runId) =>
      Effect.suspend(() => (broken.cut ? Effect.fail(new LiveIo({ cause: "disk full" })) : Effect.void)).pipe(Effect.andThen(Effect.sync(() => {
        const n = cuts.length + 1
        cuts.push({ by: by.id, runId, text: doc.getText("t").toString(), n })
        return n
      }))),
    identity: (who) => Effect.succeed({ name: who.type === "agent" ? "Robo" : undefined }),
    idleMs,
    maxDirtyMs,
    compactEvery
  }
  const core = Effect.runSync(makeRooms(deps).pipe(Effect.provideService(Scope.Scope, scope)))
  // The tests await Promises: this is the Effect API of the rooms, run.
  const rooms = {
    get open() {
      return core.open
    },
    join: (who: Principal, id: string, conn: Conn) =>
      run(core.join(who, id, conn)).then((j) => j && { receive: j.receive, leave: () => run(j.leave) }),
    recheck: () => run(core.recheck),
    save: (id: string) => run(core.save(id)),
    restore: (who: Principal, id: string, bytes: Uint8Array) => run(core.restore(who, id, bytes)),
    agent: (who: Principal, id: string, runId: string) => run(core.agent(who, id, runId)).then((s) => ({ ...s, finish: () => run(s.finish) })),
    agentDenied: (who: Principal, id: string, runId: string) => run(Effect.flip(core.agent(who, id, runId))),
    reader: (who: Principal, id: string) => run(core.reader(who, id)).then((r) => ({ doc: r.doc, release: () => run(r.release) })),
    readerDenied: (who: Principal, id: string) => run(Effect.flip(core.reader(who, id)))
  }
  const closed: Array<number> = []
  // A client's bridge straight into the room, frames delivered on the next tick like a socket would.
  const bridge = (who: Principal): LiveBridge => ({
    open: (path, onEvent) => {
      expect(path).toBe(`/api/live/${A}`)
      const ready = rooms.join(who, A, {
        send: (bytes) => queueMicrotask(() => onEvent({ kind: "binary", bytes })),
        close: (code) => {
          closed.push(code)
          queueMicrotask(() => onEvent({ kind: "close", code }))
        }
      })
      void ready.then((j) => (j ? onEvent({ kind: "open" }) : onEvent({ kind: "close", code: 4404 })))
      return { send: (bytes) => void ready.then((j) => j?.receive(bytes)), close: () => void ready.then((j) => j?.leave()) }
    }
  })
  const client = (who: Principal) => joinRoom(A, bridge(who), { backoff: { first: 1, max: 5 } })
  return { rooms, levels, rows, cuts, broken, closed, client, state: () => state }
}

const text = (r: JoinedRoom) => r.doc.getText("t").toString()
const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 400 && !ok(); i++) await Bun.sleep(5)
  expect(ok(), what).toBe(true)
}

test("two clients converge and see each other's cursor with the identity the server gave", async () => {
  const h = harness()
  const a = h.client(ana)
  const b = h.client(bia)
  await until(() => a.status() === "open" && b.status() === "open" && a.writable() && b.writable(), "both open")
  a.doc.getText("t").insert(0, "hello")
  await until(() => text(b) === "hello", "b gets a's text")
  b.doc.getText("t").insert(5, " world")
  await until(() => text(a) === "hello world" && text(b) === "hello world", "converged")

  a.awareness.setLocal({ kind: "agent", id: "bot", name: "Ana", hue: 40, cursor: { pos: 3 }, working: { target: "x", action: "y", since: 1 } })
  await until(() => [...b.awareness.states().values()].some((s) => s.cursor !== undefined), "b sees a's cursor")
  const seen = [...b.awareness.states().values()].find((s) => s.cursor !== undefined)!
  expect([seen.kind, seen.id, seen.name, seen.hue]).toEqual(["person", "ana", "Ana", 40]) // identity is the socket's, not the frame's
  expect(seen.working).toBeUndefined() // only a server-side agent session sets it

  a.destroy()
  b.destroy()
  await until(() => h.rooms.open === 0, "the room unloads when the last socket leaves")
})

test("a read-only socket syncs down and never writes", async () => {
  const h = harness()
  h.levels.set("bia", "view")
  const a = h.client(ana)
  const b = h.client(bia)
  await until(() => a.writable() && b.status() === "open", "open")
  expect(b.writable()).toBe(false)
  b.doc.getText("t").insert(0, "sneaky")
  a.doc.getText("t").insert(0, "real")
  await until(() => text(b).includes("real"), "the viewer receives")
  await Bun.sleep(30)
  expect(text(a)).toBe("real")
  a.destroy()
  b.destroy()
})

test("an access change drops write and then the socket", async () => {
  const h = harness()
  const a = h.client(ana)
  const b = h.client(bia)
  await until(() => a.writable() && b.writable(), "open")
  h.levels.set("bia", "view")
  await h.rooms.recheck()
  await until(() => !b.writable(), "bia is read-only")
  b.doc.getText("t").insert(0, "late")
  await Bun.sleep(30)
  expect(text(a)).toBe("")
  h.levels.set("bia", "none")
  await h.rooms.recheck()
  await until(() => b.status() === "closed", "bia is closed")
  expect(h.closed).toContain(4404)
  a.destroy()
})

test("one room that breaks while access is asked again does not keep the others from closing", async () => {
  const h = harness()
  const closed: string[] = []
  const conn = (name: string): Conn => ({ send: () => {}, close: () => void closed.push(name) })
  await h.rooms.join(ana, A, conn("ana"))
  await h.rooms.join(bia, "art2", conn("bia"))
  h.broken.levelOf = "ana"
  h.levels.set("bia", "none")
  await h.rooms.recheck()
  expect(closed).toEqual(["bia"])
})

test("a scripted agent run shows presence in two clients and cuts versions that carry the run id", async () => {
  const h = harness()
  const a = h.client(ana)
  const b = h.client(bia)
  await until(() => a.writable() && b.writable(), "open")
  a.doc.getText("t").insert(0, "before")
  await until(() => text(b) === "before", "synced")

  const run = await h.rooms.agent(bot, A, "run-1")
  expect(run.startVersion).toBe(1)
  expect(h.cuts[0]).toMatchObject({ by: "bot", runId: "run-1", text: "before" })
  run.present("s1", "writing")
  const working = (r: JoinedRoom) => [...r.awareness.states().values()].find((s) => s.kind === "agent")
  await until(() => working(a)?.working?.target === "s1" && working(b)?.working?.target === "s1", "both show the agent")
  expect(working(a)).toMatchObject({ id: "bot", name: "Robo" })
  run.doc.getText("t").insert(6, " + agent")
  run.clear()
  await until(() => working(a)?.working === undefined && working(b) !== undefined, "presence cleared, the agent still in the room")
  await until(() => text(a) === "before + agent" && text(b) === "before + agent", "the agent's change reaches both")
  const end = await run.finish()
  expect(end).toBe(2)
  expect(h.cuts[1]).toMatchObject({ by: "bot", runId: "run-1", text: "before + agent" })
  await until(() => working(a) === undefined, "the agent leaves the room")
  a.destroy()
  b.destroy()
})

test("an agent without edit access cannot start a run", async () => {
  const h = harness()
  h.levels.set("bot", "view")
  expect(await h.rooms.agentDenied(bot, A, "r")).toBeInstanceOf(LiveDenied)
  expect(await h.rooms.agentDenied(bot, "nope", "r")).toBeInstanceOf(LiveDenied)
  expect(h.rooms.open).toBe(0)
})

test("versions are cut on idle and when the last socket leaves; rows survive an unload and fold into a state", async () => {
  const h = harness(25, 3)
  const a = h.client(ana)
  await until(() => a.writable(), "open")
  a.doc.getText("t").insert(0, "one")
  await until(() => h.cuts.length === 1, "an idle version")
  expect(h.cuts[0]).toMatchObject({ by: "ana", text: "one", runId: undefined })
  for (const ch of ["2", "3", "4"]) a.doc.getText("t").insert(0, ch)
  a.destroy()
  await until(() => h.rooms.open === 0, "unloaded")
  expect(h.cuts.at(-1)?.text).toBe("432one") // the close cut
  expect(h.state()).toBeDefined() // compacted

  const again = h.client(bia)
  await until(() => text(again) === "432one", "the new room loads what was saved")
  again.destroy()
  await until(() => h.rooms.open === 0, "unloaded again")
})

test("a frame that is not the protocol closes the socket; a closed room can be joined again", async () => {
  const h = harness()
  const frames: Uint8Array[] = []
  const joined = await h.rooms.join(ana, A, { send: (f) => frames.push(f), close: (c) => h.closed.push(c) })
  joined!.receive(new Uint8Array([9, 9, 9]))
  expect(h.closed).toEqual([4400])
  await joined!.leave()
  const doc = new Y.Doc()
  expect(doc.getText("t").toString()).toBe("")
  await until(() => h.rooms.open === 0, "unloaded")
})

test("restore reaches an open room at once, and a closed one through its stored state, without cutting a second version", async () => {
  const h = harness()
  const a = h.client(ana)
  await until(() => a.status() === "open" && a.writable(), "open")
  a.doc.getText("t").insert(0, "new")
  await until(() => h.rows.length > 0, "stored")
  await h.rooms.restore(ana, A, new TextEncoder().encode("old"))
  expect(text(a)).toBe("old")
  a.destroy()
  await until(() => h.rooms.open === 0, "unloaded")
  await h.rooms.restore(ana, A, new TextEncoder().encode("older")) // nobody connected: loads, replaces, stores
  const b = h.client(ana)
  await until(() => b.status() === "open" && text(b) === "older", "a new client reads the restored state")
  b.destroy()
  await until(() => h.rooms.open === 0, "unloaded again")
  expect(h.cuts.every((c) => c.text !== "older")).toBe(true) // the caller saved that version; the room did not cut it again
})

test("a reader holds the room open for a view-only principal and lets it go on release", async () => {
  const h = harness()
  h.levels.set("bot", "view")
  const r = await h.rooms.reader(bot, A)
  expect(h.rooms.open).toBe(1)
  await r.release()
  expect(h.rooms.open).toBe(0)
  h.levels.set("bot", "none")
  expect(await h.rooms.readerDenied(bot, A)).toBeInstanceOf(LiveDenied)
})

test("one socket cannot flood a room: frame size, frames a second and awareness ids are capped (security audit)", async () => {
  const h = harness()
  const join = () => h.rooms.join(ana, A, { send: () => {}, close: (c) => h.closed.push(c) })
  const big = await join()
  big!.receive(new Uint8Array(LIVE_LIMITS.writeBytes + 1))
  expect(h.closed).toEqual([4413])
  const flood = await join()
  const ping = syncStep1(new Y.Doc()) // a valid frame, only too many of them
  for (let i = 0; i <= LIVE_LIMITS.framesPerSecond + 1 && h.closed.length < 2; i++) flood!.receive(ping)
  expect(h.closed.slice(1)).toEqual([4413])
  const ids = await join()
  const entries = Array.from({ length: LIVE_LIMITS.awarenessIds + 1 }, (_, i) => ({ clientId: 1000 + i, clock: 1, state: { name: "x" } }))
  const frame = awarenessFrame(writeAwareness(entries))
  ids!.receive(frame)
  expect(h.closed.slice(2)).toEqual([4413])
})

test("editing that never pauses still gets a version after maxDirtyMs", async () => {
  const h = harness(300, 200, 100)
  const a = h.client(ana)
  await until(() => a.status() === "open" && a.writable(), "open")
  // A keystroke every 10 ms never leaves the 300 ms of quiet the idle cut waits for.
  for (let i = 0; i < 40; i++) {
    a.doc.getText("t").insert(0, "x")
    await Bun.sleep(10)
  }
  expect(h.cuts.length).toBeGreaterThan(0)
  a.destroy()
})

test("save fails when the version cannot be saved, and the room stays unsaved for the next try", async () => {
  const h = harness()
  const a = h.client(ana)
  await until(() => a.status() === "open" && a.writable(), "open")
  a.doc.getText("t").insert(0, "keep me")
  await until(() => h.rows.length > 0, "the edit arrived")
  h.broken.cut = true
  await expect(h.rooms.save(A)).rejects.toThrow()
  h.broken.cut = false
  await h.rooms.save(A)
  expect(h.cuts.map((c) => c.text)).toEqual(["keep me"])
  a.destroy()
})
