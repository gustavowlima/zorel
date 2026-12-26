import { expect, test } from "bun:test"
import { Effect, Fiber, Scope, Stream } from "effect"
import { join } from "node:path"
import type { Access } from "@zorel/contracts"
import type { EngineEvent } from "#server/engines"
import { helperHook, openClaudeSession } from "./claude-sdk"
import { FAKE_CLAUDE, gone, onPath, posix } from "./fixtures/programs"
import { reachOf } from "./fs-scope"
import type { EngineSession } from "./session"

// A `claude` on the PATH that is the fixture: the real SDK talks to it, no AI is reached.
const dir = onPath({ claude: FAKE_CLAUDE })
const open = async (over: { access?: Access; approve?: () => Effect.Effect<boolean> } = {}) => {
  const s = await openClaudeSession({ model: "claude-cli/opus", system: "S", cwd: join(dir, "w"), reach: reachOf(join(dir, "data"), "c", undefined), web: false, nativeSkills: false, gatewayUrl: "http://127.0.0.1:9/mcp", access: over.access ?? "full", approve: over.approve ?? (() => Effect.succeed(false)) }).pipe(Effect.provideService(Scope.Scope, Scope.makeUnsafe()), Effect.runPromise)
  if (typeof s === "string") throw new Error(s)
  return s
}
const turn = (s: EngineSession, prompt: string) => Effect.runPromise(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt }))) as Promise<EngineEvent[]>

const call = { inputTokens: 14, outputTokens: 2, cachedTokens: 4 }
const twice = { inputTokens: 28, outputTokens: 4, cachedTokens: 8 }
const read = (n: number, status: "running" | "ok", output: string): EngineEvent => ({ type: "step", step: { id: `t${n}`, kind: "read", title: "Read a.ts", detail: "a.ts", files: ["a.ts"], status, output } })
const echo = (n: number, text: string): EngineEvent[] => [read(n, "running", ""), { type: "call", usage: call }, { type: "usage", usage: call }, read(n, "ok", "body"), { type: "text", delta: `echo ${n} ${text}` }, { type: "call", usage: call }, { type: "usage", usage: twice }, { type: "done", usage: call }]

test.skipIf(!posix)("claude: one process for the session's turns, each turn's events whole and in order, gone once closed", async () => {
  const s = await open()
  expect(await turn(s, "hi")).toEqual(echo(1, "hi"))
  const pid = s.pid!()!
  expect(await turn(s, "again")).toEqual(echo(2, "again"))
  expect(s.pid!()).toBe(pid)
  await Effect.runPromise(s.close)
  expect(await gone(pid)).toBe(true)
}, 30_000)

test.skipIf(!posix)("claude: a helper's steps show under what it was asked, its words stay out of the reply, and its tokens count", async () => {
  const s = await open()
  const events = await turn(s, "helper")
  const steps = events.flatMap((e) => (e.type === "step" ? [[e.step.id, e.step.title, e.step.status, e.step.output]] : []))
  expect(steps).toEqual([
    ["h1", "Look at A", "running", ""],
    ["h2", "Look at A: Read a.ts", "running", ""],
    ["h2", "Look at A: Read a.ts", "ok", "body"],
    ["h1", "Look at A", "ok", "A is here\n  indented"]
  ])
  expect(events.filter((e) => e.type === "text")).toEqual([{ type: "text", delta: "found" }])
  expect(events.filter((e) => e.type === "call")).toHaveLength(2) // the agent's own; the helper's isn't its context
  expect(events.at(-1)).toEqual({ type: "done", usage: twice })
  await Effect.runPromise(s.close)
}, 30_000)

test("every helper is the read-only one, and the reply waits for it", async () => {
  const asked = { hook_event_name: "PreToolUse", tool_name: "Agent", tool_input: { description: "d", prompt: "p", subagent_type: "general-purpose", run_in_background: true } } as unknown as Parameters<typeof helperHook>[0]
  expect(await helperHook(asked)).toEqual({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { description: "d", prompt: "p", subagent_type: "helper", run_in_background: false } } })
})

test.skipIf(!posix)("claude: a burst longer than any buffer arrives whole, even to a slow reader", async () => {
  const s = await open()
  const events = await Effect.runPromise(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt: "flood" }).pipe(Stream.tap((e) => (e.type === "text" && e.delta.endsWith("00,") ? Effect.sleep("5 millis") : Effect.void)))))
  expect(events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("")).toBe(Array.from({ length: 3000 }, (_, i) => `${i},`).join(""))
  expect(events.at(-1)).toEqual({ type: "done", usage: call })
  await Effect.runPromise(s.close)
}, 30_000)

test.skipIf(!posix)("claude: a steer joins the running turn; with none running it's refused", async () => {
  const s = await open()
  expect(await Effect.runPromise(s.steer!("nobody home"))).toBe(false)
  const fiber = Effect.runFork(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt: "hang" })))
  await Bun.sleep(1000)
  expect(await Effect.runPromise(s.steer!("use src"))).toBe(true)
  const events = await Effect.runPromise(Fiber.join(fiber))
  expect(events).toEqual([{ type: "text", delta: "partial" }, { type: "text", delta: "\n\ncorrected: use src" }, { type: "call", usage: call }, { type: "usage", usage: call }, { type: "done", usage: call }])
  await Effect.runPromise(s.close)
}, 30_000)

test.skipIf(!posix)("claude: Stop interrupts the turn and keeps the session, also with a full buffer nobody reads", async () => {
  const s = await open()
  const fiber = Effect.runFork(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt: "hang" })))
  await Bun.sleep(1000)
  const at = Date.now()
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect(Date.now() - at).toBeLessThan(2000)
  expect(s.alive()).toBe(true)
  const stuck = Effect.runFork(Stream.runForEach(s.turn({ model: "claude-cli/opus", prompt: "flood" }), () => Effect.never))
  await Bun.sleep(500)
  await Effect.runPromise(Fiber.interrupt(stuck))
  expect(await turn(s, "after")).toEqual(echo(3, "after"))
  await Effect.runPromise(s.close)
}, 30_000)

test.skipIf(!posix)("claude: a process that dies midway fails the turn and the session", async () => {
  const s = await open()
  const why = "Claude Code failed: Claude Code process exited with code 3"
  expect(await turn(s, "die")).toEqual([{ type: "error", message: `Claude Code exited without an answer (code ?).\n${why}`, failure: { reason: "unavailable" } }])
  expect(s.alive()).toBe(false)
  expect(await turn(s, "late")).toEqual([{ type: "error", message: why, failure: { reason: "unavailable" } }])
  await Effect.runPromise(s.close)
}, 30_000)

test.skipIf(!posix)("claude: a command that needs the person waits for their answer", async () => {
  for (const ok of [true, false]) {
    const s = await open({ access: "ask", approve: () => Effect.succeed(ok) })
    expect((await turn(s, "ask:rm -rf x"))[0]).toEqual({ type: "text", delta: `decision ${ok ? "allow" : "deny"}` })
    await Effect.runPromise(s.close)
  }
}, 30_000)

test.skipIf(!posix)("claude: a turn that ignores Stop is ended with its process; one closed under a turn tells it", async () => {
  const s = await open()
  const fiber = Effect.runFork(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt: "deaf" })))
  await Bun.sleep(1000)
  await Effect.runPromise(Fiber.interrupt(fiber))
  expect(s.alive()).toBe(false) // the next turn opens a new one
  expect(await gone(s.pid!()!)).toBe(true)

  const other = await open()
  const running = Effect.runFork(Stream.runCollect(other.turn({ model: "claude-cli/opus", prompt: "hang" })))
  await Bun.sleep(1000)
  await Effect.runPromise(other.close)
  expect((await Effect.runPromise(Fiber.join(running))).at(-1)).toMatchObject({ type: "error", failure: { reason: "unavailable" } })
}, 30_000)

test.skipIf(!posix)("claude: images go with the message; one that's gone from disk fails the turn and keeps the session", async () => {
  const s = await open()
  const file = join(dir, "a.png")
  await Bun.write(file, "png")
  const withImage = (path: string) => Effect.runPromise(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt: "see", images: [{ name: "a.png", mime: "image/png", path }] })))
  expect(await withImage(file)).toEqual(echo(1, "see|<image>"))
  expect((await withImage(join(dir, "gone.png")))[0]).toMatchObject({ type: "error" })
  expect(await turn(s, "after")).toEqual(echo(2, "after"))
  await Effect.runPromise(s.close)
}, 30_000)
