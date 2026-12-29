// Routine limits and quiet runs: the hourly cap on automatic turns (counted from the store), and a run that has nothing
// to report (NOTHING_TO_REPORT): quiet, no notice, no reply saved and its prompt hidden from the chat, the run kept in history.
// The engine is a fake that answers what the test says; nothing reaches a real model.
import { expect, test } from "bun:test"
import type { Notice } from "@zorel/contracts/events"
import { Effect, Fiber, Layer, Stream } from "effect"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { BrowserService } from "#server/browser/browser"
import { DataDir } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { Engines, type EngineEvent } from "#server/engines"
import { Pricing } from "#server/accounts/pricing"
import type { RoutineFibers } from "./routine-fibers"
import { shouldTell, todayOf } from "./routine-runs"
import { notices, RoutineScheduler, runRoutine } from "./routines"
import { Runtime } from "#server/runtime"
import { parseMaxAutomatic, MAX_AUTOMATIC_KEY, MAX_AUTOMATIC_DEFAULT, NOTHING_TO_REPORT } from "#server/runtime/policy"
import { DELTA_RULE, OUTCOME_RULE } from "./schedule"
import { Secrets } from "#server/secrets"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { Connections } from "#server/connectors/connections"

const PRICES = { anthropic: { "claude-sonnet-5-5": { cost: { input: 2, output: 10, cache_read: 0.1 }, family: "claude-sonnet", release_date: "2026-09-28" } } }

// The scheduler runs as in the app (it finishes the runs); the engine answers `reply` to every turn, once `gate` is open
// (a test closes it to keep a turn in flight).
let reply = ""
let gate: Promise<void> = Promise.resolve()
const Fake = Layer.succeed(Engines, {
  run: () => Stream.unwrap(Effect.promise(() => gate.then(() => Stream.make<EngineEvent[]>({ type: "text", delta: reply }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })))),
})
const layer = () => {
  const base = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(Fake, Tools.layer), Layer.provideMerge(Secrets.memory(), Store.layer(":memory:"))), DataDir.layer(join(tmpdir(), "zorel-routine-limits")))
  const withRuntime = Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed(PRICES), Audit.layer, Connections.layer, BrowserService.layer), base))
  return Layer.provideMerge(RoutineScheduler, withRuntime)
}
type Services = Store | Runtime | DataDir | Engines | Secrets | Tools | RoutineFibers
const runWith = <A>(f: Effect.Effect<A, unknown, Services>) => Effect.runPromise(Effect.scoped(f.pipe(Effect.provide(layer()))) as Effect.Effect<A>)

const routineOf = (store: typeof Store.Service, name: string, agentName = name) =>
  Effect.gen(function* () {
    const agent = yield* store.createAgent({ name: agentName, instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
    return yield* store.createRoutine({ agentId: agent.id, chatId: chat.id, name, prompt: "Check it", cron: null, token: null, nextRunAt: null, watch: null })
  })

// Waits until `n` runs of the routine are done (the scheduler finishes each one).
const settled = (store: typeof Store.Service, routineId: string, n: number) =>
  Effect.gen(function* () {
    for (let i = 0; i < 400; i++) {
      if ((yield* store.routineRunsOf(routineId)).filter((x) => x.state === "done").length >= n) return
      yield* Effect.sleep("20 millis")
    }
    return yield* Effect.die(new Error(`routine runs did not finish: ${n}`))
  })

test("the cap setting: absent is 30, 0 is unlimited, junk and negatives fall back to the default", () => {
  expect(MAX_AUTOMATIC_KEY).toBe("maxAutomaticPerHour")
  expect(parseMaxAutomatic(undefined)).toBe(MAX_AUTOMATIC_DEFAULT)
  expect(parseMaxAutomatic("")).toBe(30)
  expect(parseMaxAutomatic("0")).toBe(0)
  expect(parseMaxAutomatic("5")).toBe(5)
  expect(parseMaxAutomatic("2.7")).toBe(2)
  expect(parseMaxAutomatic("-1")).toBe(30)
  expect(parseMaxAutomatic("many")).toBe(30)
})

test("the hourly count is per agent that ran the turn: a teammate's automatic turn counts toward the teammate", () =>
  runWith(
    Effect.gen(function* () {
      const store = yield* Store
      reply = "Done.\nOutcome: nothing"
      const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
      const helper = yield* store.createAgent({ name: "Helper", instructions: "", model: "x/y" })
      const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
      // The prompt names the teammate: its turn is the one that runs (and is counted).
      const r = yield* store.createRoutine({ agentId: lead.id, chatId: chat.id, name: "Routed", prompt: "@Helper check it", cron: null, token: null, nextRunAt: null, watch: null })
      yield* runRoutine(r.id, "hook-1", { n: 1 })
      yield* settled(store, r.id, 1)
      expect(yield* store.automaticTurnsSince(helper.id, 0)).toBe(1)
      expect(yield* store.automaticTurnsSince(lead.id, 0)).toBe(0)
    })
  ))

test("quiet runs: the prompt asks for NOTHING_TO_REPORT; a quiet run is never announced and counts as quiet in Today", () => {
  expect(OUTCOME_RULE).toContain(`exactly ${NOTHING_TO_REPORT}`)
  expect(DELTA_RULE).toContain(`exactly ${NOTHING_TO_REPORT}`)
  expect(shouldTell("quiet", "every", true, false)).toBe("skip")
  const runs = [
    { state: "done", outcome: "quiet" as const, readAt: null, createdAt: 2 },
    { state: "done", outcome: "nothing" as const, readAt: null, createdAt: 1 }
  ]
  expect(todayOf(runs, 0).quiet).toBe(2)
  expect(todayOf(runs, 0).needs).toEqual([])
})

test("the hourly cap: automatic runs past it are skipped and recorded, Run now is not capped, the count is kept in the store", () =>
  runWith(
    Effect.gen(function* () {
      const store = yield* Store
      reply = "Two new items.\nOutcome: something new"
      yield* store.setPreference(MAX_AUTOMATIC_KEY, "2")
      const r = yield* routineOf(store, "Cap")
      const other = yield* routineOf(store, "Other")
      for (const n of [1, 2, 3]) yield* runRoutine(r.id, `hook-${n}`, { n })
      yield* settled(store, r.id, 3)

      const runs = yield* store.routineRunsOf(r.id)
      const skipped = runs.filter((x) => x.summary.startsWith("Skipped"))
      expect(skipped).toHaveLength(1)
      expect(skipped[0]).toMatchObject({ state: "done", outcome: null, deliveryNote: "skipped", turnId: null })
      expect(runs.filter((x) => x.outcome === "something")).toHaveLength(2)
      expect((yield* store.routine(r.id))!.lastStatus).toBe("skipped")
      expect(yield* store.automaticTurnsSince(r.agentId, 0)).toBe(2)
      expect(yield* store.automaticTurnsSince(other.agentId, 0)).toBe(0) // another agent's turns don't count

      // A person's "Run now" is not an automatic turn: it starts past the cap and is not counted.
      yield* Effect.sleep("100 millis") // the chat is free again once the last turn's worker has let go
      const now = yield* runRoutine(r.id, "now-1")
      expect(now).toBe("started")
      yield* settled(store, r.id, 4)
      expect(yield* store.automaticTurnsSince(r.agentId, 0)).toBe(2)

      // 0 = unlimited: the next automatic run starts.
      yield* store.setPreference(MAX_AUTOMATIC_KEY, "0")
      yield* Effect.sleep("100 millis")
      yield* runRoutine(r.id, "hook-4", { n: 4 })
      yield* settled(store, r.id, 5)
      expect((yield* store.routineRunsOf(r.id)).filter((x) => x.summary.startsWith("Skipped"))).toHaveLength(1)
      expect(yield* store.automaticTurnsSince(r.agentId, 0)).toBe(3)
    })
  ))

test("quiet run: NOTHING_TO_REPORT leaves no notice and no chat message, and the run is kept; a sentence around it is a normal reply", () =>
  runWith(
    Effect.gen(function* () {
      const store = yield* Store
      const r = yield* routineOf(store, "Quiet")
      const got: Notice[] = []
      const listener = yield* Stream.fromPubSub(notices).pipe(Stream.runForEach((n) => Effect.sync(() => void got.push(n))), Effect.forkChild)
      yield* Effect.sleep("50 millis")

      reply = NOTHING_TO_REPORT
      yield* runRoutine(r.id, "hook-1", { n: 1 })
      yield* settled(store, r.id, 1)
      const [quiet] = yield* store.routineRunsOf(r.id)
      expect(quiet).toMatchObject({ outcome: "quiet", summary: "", report: "", messageId: null, deliveredAt: null })
      expect(yield* store.messages(r.chatId)).toEqual([])
      expect(got).toEqual([])

      // Not exactly the sentinel: a normal run, announced, its messages kept.
      reply = `${NOTHING_TO_REPORT} except one thing\nOutcome: needs you`
      yield* Effect.sleep("100 millis")
      yield* runRoutine(r.id, "hook-2", { n: 2 })
      yield* settled(store, r.id, 2)
      const kept = (yield* store.routineRunsOf(r.id)).find((x) => x.outcome === "needs")!
      expect(kept.summary).toBe(`${NOTHING_TO_REPORT} except one thing`)
      expect((yield* store.messages(r.chatId)).length).toBe(2)
      expect(got.map((n) => n.routineId)).toEqual([r.id])

      yield* Effect.sleep("100 millis")
      yield* Fiber.interrupt(listener)
    })
  ))

test("quiet run: a person's message written while the run is in flight survives; only the run's prompt is hidden", () =>
  runWith(
    Effect.gen(function* () {
      const store = yield* Store
      const r = yield* routineOf(store, "Quiet in flight")
      let open = () => {}
      gate = new Promise<void>((resolve) => (open = resolve))
      yield* Effect.ensuring(
        Effect.gen(function* () {
          reply = NOTHING_TO_REPORT
          yield* runRoutine(r.id, "hook-3", { n: 3 })
          // The run's prompt is in the chat while the engine holds its answer; then the person writes in the same chat.
          for (let i = 0; i < 200 && (yield* store.messages(r.chatId)).length === 0; i++) yield* Effect.sleep("10 millis")
          yield* store.addMessage({ chatId: r.chatId, role: "user", agentId: null, text: "my own note", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
          open()
          yield* settled(store, r.id, 1)
        }),
        Effect.sync(() => {
          open()
          gate = Promise.resolve()
        })
      )

      const [quiet] = yield* store.routineRunsOf(r.id)
      expect(quiet).toMatchObject({ outcome: "quiet", messageId: null })
      const turn = yield* store.turnRow(quiet!.turnId!)
      expect(turn).toMatchObject({ state: "completed", quiet: true, messageId: null })
      expect((yield* store.messages(r.chatId)).map((m) => m.text)).toEqual(["my own note"])
    })
  ))
