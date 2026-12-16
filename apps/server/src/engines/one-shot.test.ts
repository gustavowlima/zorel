import { afterAll, beforeAll, expect, test } from "bun:test"
import { BunServices } from "@effect/platform-bun"
import { Effect, Exit, Fiber, Scope, Stream } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { Engines, type EngineEvent, readAntigravityLimits, readAntigravityModels } from "../engines.ts"
import { Secrets } from "../secrets.ts"
import { makeClaudeCommands, readClaudeLimits, readClaudeModels } from "./claude-sdk.ts"
import { readCodexLimits, readCodexModels } from "./codex.ts"
import { reachOf } from "./fs-scope.ts"
import { openRpc } from "./rpc.ts"

// The CLIs run once and read to their end, with programs of the same names on the PATH: no AI is reached.
const CODEX = `#!/usr/bin/env bun
const prompt = await Bun.stdin.text()
const send = (m) => console.log(JSON.stringify(m))
send({ type: "item.completed", item: { type: "agent_message", text: "pid " + process.pid } })
if (prompt === "die") {
  console.error("one\\ntwo: 503 overloaded")
  process.exit(3)
}
if (prompt === "hang") await new Promise((r) => setTimeout(r, 60_000))
send({ type: "item.completed", item: { type: "agent_message", text: prompt } })
process.stdout.write(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 5, output_tokens: 2 } })) // no newline at the end
`
// agy's models, and the limits of the account whose HOME it runs with (the default one: no reading).
const AGY = `#!/usr/bin/env bun
if (process.argv[2] === "models") console.log("Fetching…\\ngemini-a\\tGemini A")
else if (process.env.HOME.endsWith("extra")) console.log("Gemini models\\tWeekly Limit Remaining\\t75%\\t2027-01-01T00:00:00Z")
else console.error("not signed in")
`
const posix = process.platform !== "win32"
const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-one-shot-")))
const path = process.env.PATH
beforeAll(() => {
  writeFileSync(join(dir, "codex"), CODEX)
  chmodSync(join(dir, "codex"), 0o755)
  writeFileSync(join(dir, "agy"), AGY)
  writeFileSync(join(dir, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${join(import.meta.dir, "fixtures", "fake-claude.ts")}" "$@"\n`)
  for (const name of ["agy", "claude"]) chmodSync(join(dir, name), 0o755)
  process.env.PATH = `${dir}${delimiter}${path}`
})
afterAll(() => {
  process.env.PATH = path
  rmSync(dir, { recursive: true, force: true })
})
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
const pidOf = (events: ReadonlyArray<EngineEvent>) => Number(/^pid (\d+)$/.exec(events[0]?.type === "text" ? events[0].delta : "")?.[1])

// `use` gets the one-shot turn; the engines live while it runs.
const withTurn = <A, E>(text: string, use: (events: Stream.Stream<EngineEvent>) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const engines = yield* Engines
      return yield* use(engines.run({ model: "codex-cli/default", system: "S", messages: [{ role: "user", text }], cwd: join(dir, "w"), reach: reachOf(join(dir, "data"), "c", undefined) }))
    }).pipe(Effect.provide(Engines.layer), Effect.provide(Secrets.memory()))
  )

test.skipIf(!posix)("a one-shot turn: its events in order, the last line without its newline too", async () => {
  const events = await withTurn("hello", Stream.runCollect)
  expect(events.slice(1)).toEqual([{ type: "text", delta: "\n\nhello" }, { type: "done", usage: { inputTokens: 5, outputTokens: 2 } }])
}, 30_000)

test.skipIf(!posix)("a CLI that dies midway: its exit code, the end of its stderr and why", async () => {
  const events = await withTurn("die", Stream.runCollect)
  expect(events.slice(1)).toEqual([{ type: "error", message: "Codex exited without an answer (code 3).\none\ntwo: 503 overloaded", failure: { reason: "unavailable" } }])
}, 30_000)

test.skipIf(!posix)("Stop ends the CLI", async () => {
  const seen: EngineEvent[] = []
  await withTurn("hang", (events) =>
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(Stream.runForEach(events, (e) => Effect.sync(() => void seen.push(e))))
      while (!seen.length) yield* Effect.sleep("10 millis")
      yield* Fiber.interrupt(fiber)
    })
  )
  expect(await gone(pidOf(seen))).toBe(true)
}, 30_000)

// ---------- an account's readings ----------
const read = <A, E>(reading: Effect.Effect<A, E, ChildProcessSpawner.ChildProcessSpawner>) => Effect.runPromise(Effect.provide(reading, BunServices.layer))

test.skipIf(!posix)("Antigravity's models and limits; an account that gives no reading fails with what it said", async () => {
  expect(await read(readAntigravityModels)).toEqual([{ id: "gemini-a", name: "Gemini A", note: "" }])
  expect(await read(readAntigravityLimits(join(dir, "extra")))).toEqual([{ id: "10080m:Gemini", usedPercent: 25, resetsAt: Date.parse("2027-01-01T00:00:00Z") }])
  expect((await read(Effect.flip(readAntigravityLimits(dir)))).message).toBe("agy /usage gave no reading: not signed in")
}, 30_000)

test.skipIf(!posix)("Claude's limits, models and commands; the commands are read once for those who ask together and after", async () => {
  expect(await read(readClaudeLimits(undefined))).toEqual([{ id: "five_hour", usedPercent: 12, resetsAt: Date.parse("2027-01-01T00:00:00.000Z") }, { id: "model:Opus", usedPercent: 3, resetsAt: null }])
  expect(await read(readClaudeModels(undefined))).toEqual([{ id: "opus", name: "Opus 5.5", note: "Best" }])
  await read(
    Effect.scoped(
      Effect.gen(function* () {
        const commands = yield* makeClaudeCommands
        // The first to ask leaves at once: the reading goes on for the other.
        const left = yield* Effect.forkChild(commands(undefined, dir), { startImmediately: true })
        const other = yield* Effect.forkChild(commands(undefined, dir), { startImmediately: true })
        yield* Fiber.interrupt(left)
        const got = yield* Fiber.join(other)
        expect(got).toEqual([{ name: "review", description: "Review", argumentHint: null }]) // /compact is Zorel's own
        expect(yield* commands(undefined, dir)).toBe(got)
      })
    )
  )
}, 30_000)

test("Codex's readings over its app-server: one that isn't there, dies or never answers fails by name", async () => {
  const app = (script: string) => [process.execPath, "-e", `for await (const line of console) { const m = JSON.parse(line); ${script} }`]
  const answers = app(`
    const result = { "model/list": { data: [{ model: "gpt", displayName: "GPT" }, { model: "old", hidden: true }] }, "account/rateLimits/read": { rateLimits: { primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: 1900000000 } } } }[m.method] ?? {}
    if (m.id !== undefined) console.log(JSON.stringify({ id: m.id, result }))`)
  expect(await read(readCodexModels(dir, answers))).toEqual([{ id: "gpt", name: "GPT", note: "" }])
  expect(await read(readCodexLimits(dir, answers))).toEqual([{ id: "five_hour", usedPercent: 40, resetsAt: 1_900_000_000_000 }])
  expect((await read(Effect.flip(readCodexModels(dir, app(`console.error("bad config"); process.exit(2)`))))).message).toBe("codex app-server exited (code 2).\nbad config")
  expect((await read(Effect.flip(readCodexModels(dir, [join(dir, "nothing-here")])))).message).toContain("codex app-server couldn't start")
}, 30_000)

test("a request on a program closed under it fails, it doesn't hang; one past its time too", async () => {
  await read(
    Effect.gen(function* () {
      const scope = yield* Scope.make()
      const rpc = yield* Scope.provide(openRpc([process.execPath, "-e", "for await (const _ of console) {}"], { cwd: dir, env: process.env, name: "mute" }), scope)
      expect((yield* Effect.flip(rpc.request("a", {}, 50))).message).toBe("mute didn't answer a in 0.05s.")
      const waiting = yield* Effect.forkChild(Effect.flip(rpc.request("b", {})), { startImmediately: true })
      yield* Scope.close(scope, Exit.void)
      expect((yield* Fiber.join(waiting)).gone).toBe(true)
      expect((yield* Effect.flip(rpc.request("c", {}))).gone).toBe(true)
    })
  )
}, 30_000)
