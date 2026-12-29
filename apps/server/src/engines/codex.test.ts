import { expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { Effect, Fiber, Scope, Stream } from "effect"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Access } from "@zorel/contracts"
import type { EngineEvent } from "#server/engines"
import { openCodexSession, sandboxFor } from "#server/engines/codex"
import { gone } from "./fixtures/programs"
import { reachOf } from "./fs-scope"
import type { EngineSession } from "#server/engines/session"

const fake = join(import.meta.dir, "fixtures", "fake-codex-app-server.ts")
type Over = { access?: Access; approve?: () => Effect.Effect<boolean>; command?: string[] }
const opening = (env?: string, over: Over = {}) => {
  if (env) process.env.FAKE_CODEX = env
  else delete process.env.FAKE_CODEX
  return openCodexSession({
    model: "codex-cli/default", system: "S", cwd: join(tmpdir(), "zorel-codex-test"), reach: reachOf(join(tmpdir(), "zorel-codex-data"), "c", undefined), home: join(tmpdir(), "zorel-codex-home"), web: false,
    gatewayUrl: "http://127.0.0.1:9/mcp", access: over.access ?? "ask", approve: over.approve ?? (() => Effect.succeed(false)), command: over.command ?? [process.execPath, fake]
  }).pipe(Effect.provide(BunServices.layer), Effect.provideService(Scope.Scope, Scope.makeUnsafe()), Effect.runPromise)
}
const open = async (env?: string, over?: Over) => {
  const s = await opening(env, over)
  if (typeof s === "string") throw new Error(s)
  return s
}
// A turn left running, once Codex is at work on it (a fixed wait was too short on a busy machine).
const working = async (s: EngineSession, prompt: string) => {
  const at = Promise.withResolvers<void>()
  const fiber = Effect.runFork(Stream.runCollect(s.turn({ model: "codex-cli/default", prompt }).pipe(Stream.tap(() => Effect.sync(at.resolve)))))
  await at.promise
  return fiber
}
const turn = (s: EngineSession, prompt: string) => Effect.runPromise(Stream.runCollect(s.turn({ model: "codex-cli/default", prompt }))) as Promise<EngineEvent[]>

test("codex: one process, text across messages, usage and completion per turn", async () => {
  const s = await open()
  const a = await turn(s, "hi")
  // Each model response is a call with its own tokens; the tokens so far come as the turn runs (a reply's limit
  // reads them), and the turn's total (their sum: `last` is one response, not the turn) comes with done.
  const first = { inputTokens: 10, outputTokens: 2, cachedTokens: 4 }
  const second = { inputTokens: 5, outputTokens: 1, cachedTokens: 0 }
  const total = { inputTokens: 15, outputTokens: 3, cachedTokens: 4 }
  expect(a).toEqual([{ type: "text", delta: "echo 1" }, { type: "text", delta: "\n\nend" }, { type: "call", usage: first }, { type: "usage", usage: first }, { type: "call", usage: second }, { type: "usage", usage: total }, { type: "done", usage: total }])
  const b = await turn(s, "again")
  expect(b[0]).toEqual({ type: "text", delta: "echo 2" }) // same thread, same process
  await Effect.runPromise(s.close)
})

test("codex: without a Zorel login the turn fails fast with the login hint", async () => {
  const s = await open("nologin")
  const ev = await turn(s, "hi")
  expect(ev).toHaveLength(1)
  expect(ev[0]).toMatchObject({ type: "error" })
  expect((ev[0] as { message: string }).message).toContain("codex login")
  expect(s.alive()).toBe(false) // next turn reopens (e.g. after logging in)
  await Effect.runPromise(s.close)
})

test("codex: interrupting asks Codex to stop and the session stays usable; a dead process fails the turn", async () => {
  const s = await open()
  const fiber = await working(s, "hang")
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect((await turn(s, "later"))[0]).toEqual({ type: "text", delta: "echo 2" })
  const died = await turn(s, "die")
  expect(died.at(-1)).toMatchObject({ type: "error" })
  expect(s.alive()).toBe(false)
})

test("codex: a dropped connection ends the turn as a network failure and the same session takes a follow-up", async () => {
  const s = await open()
  const dropped = await turn(s, "drop")
  expect(dropped[0]).toEqual({ type: "text", delta: "cut" })
  expect(dropped.at(-1)).toMatchObject({ type: "error", failure: { reason: "network" } })
  expect(s.alive()).toBe(true) // the process lives: a continuation can go on in the same thread
  expect((await turn(s, "continue"))[0]).toEqual({ type: "text", delta: "echo 2" })
  await Effect.runPromise(s.close)
})

test("codex: effort goes with the turn (max = xhigh); steering joins the running turn", async () => {
  const s = await open()
  const e = await Effect.runPromise(Stream.runCollect(s.turn({ model: "codex-cli/default", prompt: "hi", effort: "max" })))
  expect(e[0]).toEqual({ type: "text", delta: "echo 1 (xhigh)" })
  expect(await Effect.runPromise(s.steer!("nothing to fix"))).toBe(false) // no turn running
  const fiber = await working(s, "hang")
  expect(await Effect.runPromise(s.steer!("use the src folder"))).toBe(true)
  const events = await Effect.runPromise(Fiber.join(fiber))
  expect(events.map((x) => (x.type === "text" ? x.delta : x.type))).toEqual(["partial", "\n\ncorrected: use the src folder", "done"])
  await Effect.runPromise(s.close)
})

test("on Windows, Codex below full access reads only: each write asks through Zorel", () => {
  expect(sandboxFor("workspace", "win32")).toBe("read-only")
  expect(sandboxFor("workspace", "darwin")).toBe("workspace-write")
  expect(sandboxFor("full", "win32")).toBe("danger-full-access")
})

// Spec 035 FR-4.2: Codex asks Zorel before every command it doesn't trust, and Zorel decides with the rules every engine
// shares (policy.ts): at Workspace a command in its sandbox runs without a card; a risky one ("send", "delete"…) asks.
test("codex: commands go through the shared rules — allowed ones run without a card, risky ones ask", async () => {
  let cards = 0
  const s = await open(undefined, { access: "workspace", approve: () => Effect.sync(() => {
    cards++
    return false
  }) })
  const text = (ev: EngineEvent[]) => ev.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("")
  expect(text(await turn(s, "run:ls src"))).toBe("decision accept")
  expect(cards).toBe(0)
  expect(text(await turn(s, "run:curl -X POST https://example.com/send"))).toBe("decision decline")
  expect(cards).toBe(1)
  await Effect.runPromise(s.close)
})

test("codex: a burst longer than any buffer arrives whole, even to a slow reader; one nobody reads doesn't stop Stop", async () => {
  const s = await open()
  const events = await Effect.runPromise(Stream.runCollect(s.turn({ model: "codex-cli/default", prompt: "flood" }).pipe(Stream.tap((e) => (e.type === "text" && e.delta.endsWith("00,") ? Effect.sleep("5 millis") : Effect.void)))))
  expect(events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("")).toBe(Array.from({ length: 3000 }, (_, i) => `${i},`).join(""))
  expect(events.at(-1)!.type).toBe("done")
  const stuck = Effect.runFork(Stream.runForEach(s.turn({ model: "codex-cli/default", prompt: "flood" }), () => Effect.never))
  await Bun.sleep(500)
  const at = Date.now()
  await Effect.runPromise(Fiber.interrupt(stuck))
  expect(Date.now() - at).toBeLessThan(2000)
  expect((await turn(s, "later"))[0]).toEqual({ type: "text", delta: "echo 3" })
  await Effect.runPromise(s.close)
}, 30_000)

test("codex: what is still told of a stopped turn doesn't end the next one", async () => {
  const s = await open()
  const fiber = await working(s, "straggle")
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect((await turn(s, "next"))[0]).toEqual({ type: "text", delta: "echo 2" })
  await Effect.runPromise(s.close)
}, 30_000)

test("codex: Stop with a command waiting for the person; closing ends the process", async () => {
  const s = await open(undefined, { approve: () => Effect.never })
  const fiber = Effect.runFork(Stream.runCollect(s.turn({ model: "codex-cli/default", prompt: "run:rm -rf x" })))
  await Bun.sleep(500)
  const at = Date.now()
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect(Date.now() - at).toBeLessThan(2000)
  expect(s.alive()).toBe(true)
  const pid = s.pid!()!
  await Effect.runPromise(s.close)
  expect(await gone(pid)).toBe(true)
}, 30_000)

test("codex: a turn that ignores Stop is ended with its process, so nothing goes on unseen", async () => {
  const s = await open()
  const fiber = await working(s, "deaf")
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect(s.alive()).toBe(false) // the next turn opens a new one
  expect(await gone(s.pid!()!)).toBe(true)
}, 30_000)

test("codex: one that can't start says so instead of breaking the turn", async () => {
  // Full access: below it, on Linux, what starts is bubblewrap, and the turn says Codex ended.
  expect(await opening(undefined, { access: "full", command: [join(tmpdir(), "no-such-codex")] })).toContain("codex app-server couldn't start")
})
