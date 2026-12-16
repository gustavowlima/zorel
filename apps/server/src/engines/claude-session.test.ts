import { afterAll, beforeAll, expect, test } from "bun:test"
import { Effect, Fiber, Stream } from "effect"
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import type { Access } from "@zorel/contracts"
import type { EngineEvent } from "#server/engines.ts"
import { openClaudeSession } from "./claude-sdk.ts"
import { reachOf } from "./fs-scope.ts"
import type { EngineSession } from "./session.ts"

// A `claude` on the PATH that is the fixture: the real SDK talks to it, no AI is reached.
const posix = process.platform !== "win32"
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-claude-")))
const path = process.env.PATH
beforeAll(() => {
  writeFileSync(join(dir, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dir, "fixtures", "fake-claude.ts")}" "$@"\n`)
  chmodSync(join(dir, "claude"), 0o755)
  process.env.PATH = `${dir}${delimiter}${path}`
})
afterAll(() => {
  process.env.PATH = path
  rmSync(dir, { recursive: true, force: true })
})
const open = (over: { access?: Access; approve?: () => Promise<boolean> } = {}) => {
  const s = openClaudeSession({ model: "claude-cli/opus", system: "S", cwd: join(dir, "w"), reach: reachOf(join(dir, "data"), "c", undefined), web: false, nativeSkills: false, gatewayUrl: "http://127.0.0.1:9/mcp", access: over.access ?? "full", approve: over.approve ?? (async () => false) })
  if (typeof s === "string") throw new Error(s)
  return s
}
const turn = (s: EngineSession, prompt: string) => Effect.runPromise(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt }))) as Promise<EngineEvent[]>

const gone = async (pid: number) => {
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    await Bun.sleep(20)
  }
  return false
}
const call = { inputTokens: 14, outputTokens: 2, cachedTokens: 4 }
const twice = { inputTokens: 28, outputTokens: 4, cachedTokens: 8 }
const read = (n: number, status: "running" | "ok", output: string): EngineEvent => ({ type: "step", step: { id: `t${n}`, kind: "read", title: "Read a.ts", detail: "a.ts", files: ["a.ts"], status, output } })
const echo = (n: number, text: string): EngineEvent[] => [read(n, "running", ""), { type: "call", usage: call }, { type: "usage", usage: call }, read(n, "ok", "body"), { type: "text", delta: `echo ${n} ${text}` }, { type: "call", usage: call }, { type: "usage", usage: twice }, { type: "done", usage: call }]

test.skipIf(!posix)("claude: one process for the session's turns, each turn's events whole and in order, gone once closed", async () => {
  const s = open()
  expect(await turn(s, "hi")).toEqual(echo(1, "hi"))
  const pid = s.pid!()!
  expect(await turn(s, "again")).toEqual(echo(2, "again"))
  expect(s.pid!()).toBe(pid)
  await Effect.runPromise(s.close)
  expect(await gone(pid)).toBe(true)
}, 30_000)

test.skipIf(!posix)("claude: a burst longer than any buffer arrives whole, even to a slow reader", async () => {
  const s = open()
  const events = await Effect.runPromise(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt: "flood" }).pipe(Stream.tap((e) => (e.type === "text" && e.delta.endsWith("00,") ? Effect.sleep("5 millis") : Effect.void)))))
  expect(events.flatMap((e) => (e.type === "text" ? [e.delta] : [])).join("")).toBe(Array.from({ length: 3000 }, (_, i) => `${i},`).join(""))
  expect(events.at(-1)).toEqual({ type: "done", usage: call })
  await Effect.runPromise(s.close)
}, 30_000)

test.skipIf(!posix)("claude: a steer joins the running turn; with none running it's refused", async () => {
  const s = open()
  expect(await s.steer!("nobody home")).toBe(false)
  const fiber = Effect.runFork(Stream.runCollect(s.turn({ model: "claude-cli/opus", prompt: "hang" })))
  await Bun.sleep(1000)
  expect(await s.steer!("use src")).toBe(true)
  const events = await Effect.runPromise(Fiber.join(fiber))
  expect(events).toEqual([{ type: "text", delta: "partial" }, { type: "text", delta: "\n\ncorrected: use src" }, { type: "call", usage: call }, { type: "usage", usage: call }, { type: "done", usage: call }])
  await Effect.runPromise(s.close)
}, 30_000)

test.skipIf(!posix)("claude: Stop interrupts the turn and keeps the session, also with a full buffer nobody reads", async () => {
  const s = open()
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
  const s = open()
  const why = "Claude Code failed: Claude Code process exited with code 3"
  expect(await turn(s, "die")).toEqual([{ type: "error", message: `Claude Code exited without an answer (code ?).\n${why}`, failure: { reason: "unavailable" } }])
  expect(s.alive()).toBe(false)
  expect(await turn(s, "late")).toEqual([{ type: "error", message: why, failure: { reason: "unavailable" } }])
  await Effect.runPromise(s.close)
}, 30_000)

test.skipIf(!posix)("claude: a command that needs the person waits for their answer", async () => {
  for (const ok of [true, false]) {
    const s = open({ access: "ask", approve: async () => ok })
    expect((await turn(s, "ask:rm -rf x"))[0]).toEqual({ type: "text", delta: `decision ${ok ? "allow" : "deny"}` })
    await Effect.runPromise(s.close)
  }
}, 30_000)
