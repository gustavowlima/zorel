// Spec 059: a team whose agent failed with a goal open goes on by itself, or tells the person. The model is scripted.
import { expect, test } from "bun:test"
import { Effect, Layer, Stream } from "effect"
import { changes } from "#server/lib/changes"
import { Store } from "../db"
import { type EngineEvent, type EngineFailure, Engines } from "../engines"
import { runWith, scripted, until } from "../fixtures/scripted-team"
import { Runtime } from "../runtime"
import { AGAIN, nextTry } from "./watch"

test("which failures are tried again, and when", () => {
  const now = 1_000_000
  const [first, second, third] = AGAIN.waits as [number, number, number]
  expect([0, 1, 2, 3].map((n) => nextTry({ reason: "network" }, n, now))).toEqual([now + first, now + second, now + third, null])
  expect(nextTry({ reason: "limit", until: now + 9_000_000 }, 5, now)).toBe(now + 9_000_000) // the reset, however many before
  expect(nextTry({ reason: "limit", until: 0 }, 0, now)).toBe(now + first) // another account is free
  expect(nextTry({ reason: "limit" }, 0, now)).toBe(now + 60 * 60_000)
  for (const reason of ["auth", "billing", "loop", "reply_limit", "own_budget", "restarted"]) expect(nextTry({ reason }, 0, now)).toBeNull()
})

// The lead writes the goal, then each later turn does what `then` says: a failure, or an answer.
const lead = (then: (call: (name: string, args: Record<string, unknown>) => Promise<string>, n: number) => Promise<string>) => {
  let n = 0
  return scripted(async (t) => {
    if (n++ === 0) {
      await t.call("zorel_task", { action: "create", title: "The launch", done_when: ["It is live"] })
      return "FAIL"
    }
    return then(t.call, n)
  })
}
const failing = (failure: EngineFailure) => (base: Layer.Layer<Engines>) =>
  Layer.effect(Engines, Effect.map(Engines, (e) => ({ ...e, run: (t: Parameters<typeof e.run>[0]) => Stream.map(e.run(t), (x): EngineEvent => (x.type === "error" ? { ...x, failure } : x)) }))).pipe(Layer.provide(base))

const start = (names: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const agents = []
    for (const name of names) agents.push(yield* store.createAgent({ name, instructions: "", model: "x/y" }))
    const chat = yield* store.createChat({ projectId: null, agentIds: agents.map((a) => a.id), model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "We need the launch" })
    const diary = Effect.map(store.signalsOf("local", 0), (all) => all.map((s) => ({ kind: s.kind, ...s.payload }) as Record<string, unknown> & { kind: string }))
    const wrote = (n: number) => until(() => Effect.gen(function* () {
      return (yield* diary).length >= n && !runtime.busy(chat.id) && !(yield* store.activeTurns(chat.id)).length
    }))
    // What the routine tick does when the time set comes.
    const due = Effect.gen(function* () {
      const at = (yield* store.chat(chat.id))!.resumeAt!
      yield* store.setResumeAt(chat.id, null)
      return yield* runtime.goOn(chat.id, at)
    })
    return { store, runtime, agents, chat, diary, wrote, due }
  })

test("a lead that fails with its goal open is called again, up to three times, then the person is told", () =>
  runWith(lead(async () => "FAIL"), Effect.gen(function* () {
    const { store, chat, agents, diary, wrote, due } = yield* start(["Lead", "Ana"])
    const lists: string[] = []
    yield* Stream.fromPubSub(changes).pipe(Stream.runForEach((c) => Effect.sync(() => void lists.push(c.list))), Effect.forkScoped)
    yield* wrote(1)
    for (const [i, wait] of AGAIN.waits.entries()) {
      const [entry, at] = [(yield* diary).filter((d) => d.kind === "work.failed").at(-1)!, (yield* store.chat(chat.id))!.resumeAt!]
      expect(entry).toMatchObject({ chatId: chat.id, agentId: agents[0]!.id, reason: "error", next: at, needsYou: false })
      expect(Math.abs(at - Date.now() - wait)).toBeLessThan(5000)
      expect(yield* due).toBe(true)
      yield* wrote(2 * i + 3)
    }
    expect((yield* diary).map((d) => d.kind)).toEqual(["work.failed", "work.again", "work.failed", "work.again", "work.failed", "work.again", "work.failed"])
    expect((yield* diary).at(-1)).toMatchObject({ next: null, needsYou: true })
    expect(lists).toContain("chats") // the screen reads when the chat goes on
    expect((yield* store.chat(chat.id))!.resumeAt).toBeNull()
    expect((yield* store.messages(chat.id)).filter((m) => m.role === "user")).toHaveLength(1) // nothing written as if the person did
  })))

test("called again, it takes the goal to its end; an answer starts the count over", () =>
  runWith(lead(async (_call, n) => (n === 2 ? "FAIL" : n === 3 ? "Working on it" : "FAIL")), Effect.gen(function* () {
    const { diary, wrote, due } = yield* start(["Lead", "Ana"])
    yield* wrote(1)
    yield* due
    yield* wrote(3)
    yield* due // answers, and the open goal calls it once more (spec 058), which fails: the first in a row
    yield* wrote(5)
    const last = (yield* diary).at(-1)!
    expect(last.kind).toBe("work.failed")
    expect(Math.abs(Number(last.next) - Date.now() - AGAIN.waits[0]!)).toBeLessThan(5000)
  })))

test("a sign-in problem waits for the person; a limit waits for its reset", async () => {
  const reset = Date.now() + 3 * 60 * 60_000
  await runWith(failing({ reason: "auth" })(lead(async () => "FAIL")), Effect.gen(function* () {
    const { store, chat, diary, wrote } = yield* start(["Lead", "Ana"])
    yield* wrote(1)
    expect((yield* diary)[0]).toMatchObject({ reason: "auth", next: null, needsYou: true })
    expect((yield* store.chat(chat.id))!.resumeAt).toBeNull()
  }))
  await runWith(failing({ reason: "limit", until: reset })(lead(async () => "FAIL")), Effect.gen(function* () {
    const { store, chat, diary, wrote } = yield* start(["Lead", "Ana"])
    yield* wrote(1)
    expect((yield* diary)[0]).toMatchObject({ reason: "limit", next: reset, needsYou: false })
    expect((yield* store.chat(chat.id))!.resumeAt).toBe(reset)
  }))
})

test("nobody is called when the goal closed meanwhile, or in a chat with one agent", async () => {
  await runWith(lead(async () => "hi"), Effect.gen(function* () {
    const { store, chat, diary, wrote, due } = yield* start(["Lead", "Ana"])
    yield* wrote(1)
    for (const t of yield* store.plannedTasks(chat.id)) yield* store.setTaskClosed(t.id, "done")
    expect(yield* due).toBe(true) // seen to: no message about a usage limit either
    expect((yield* diary)).toHaveLength(1)
    expect((yield* store.activeTurns(chat.id))).toEqual([])
  }))
  await runWith(lead(async () => "hi"), Effect.gen(function* () {
    const { store, runtime, chat, diary, wrote } = yield* start(["Solo"])
    yield* wrote(1)
    expect((yield* diary)[0]).toMatchObject({ next: null, goal: false, needsYou: false })
    expect((yield* store.chat(chat.id))!.resumeAt).toBeNull()
    expect(yield* runtime.goOn(chat.id, 5)).toBe(false) // a wait for a usage limit, as before
  }))
})
