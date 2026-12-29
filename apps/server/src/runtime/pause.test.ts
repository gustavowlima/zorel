// Pause all agents, then Resume: what was cut goes on by itself, in the same turn, and nothing starts in between.
import { expect, test } from "bun:test"
import { type ChatState, emptyChat, reduceChat } from "@zorel/contracts/chat-state"
import { Effect, Layer, Stream } from "effect"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Store } from "#server/db"
import { type EngineEvent, Engines } from "#server/engines"
import { runWith, scripted, texts, until } from "#server/fixtures/scripted-team"
import { Runtime } from "#server/runtime"
import { seam } from "./recovery"

const setup = (names: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const [store, runtime] = [yield* Store, yield* Runtime]
    const agents = []
    for (const name of names) agents.push(yield* store.createAgent({ name, instructions: "", model: "x/y" }))
    const chat = yield* store.createChat({ projectId: null, agentIds: agents.map((a) => a.id), model: "x/y" })
    return { store, runtime, agents, chat, say: (text: string) => runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text }) }
  })

test("a turn cut by the pause goes on when resumed; a message sent meanwhile waits its turn", () => {
  const seen: string[] = []
  const engine = scripted(async (t) => {
    seen.push(t.last)
    if (seen.length === 1) await Bun.sleep(60_000)
    return `answer ${seen.length}`
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, say } = yield* setup(["Ana"])
    yield* say("write the plan")
    yield* until(() => Effect.sync(() => seen.length === 1))
    yield* say("and the budget")
    yield* runtime.setPaused(true)
    yield* Effect.sleep("150 millis")
    expect(seen).toHaveLength(1) // nothing starts while paused
    expect((yield* store.activeTurns(chat.id)).map((t) => t.state)).toEqual(["queued", "queued"])
    yield* runtime.setPaused(false)
    yield* until(() => Effect.map(texts(store, chat.id), (m) => m.includes("answer 3")))
    expect(seen[1]).toContain("go on now from exactly where you stopped")
    expect((yield* store.messages(chat.id)).filter((m) => m.role === "assistant").map((m) => [m.text, m.error])).toEqual([["answer 2", null], ["answer 3", null]])
  }))
})

test("a teammate's task cut by the pause goes on, and whoever asked hears its result, not that it ended without one", () => {
  let working = 0
  const engine = scripted(async (t) => {
    if (t.last.startsWith("Task from")) {
      working++
      await Bun.sleep(60_000)
    }
    if (t.last.includes("go on now from exactly where you stopped")) return "Status: done. The part is ready"
    if (t.last === "go") return (await t.call("zorel_start_task", { agent: "@ana", task: "Part" }), "started")
    return `heard: ${t.last}`
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, say } = yield* setup(["Lead", "Ana"])
    yield* say("go")
    yield* until(() => Effect.sync(() => working === 1))
    yield* until(() => Effect.map(texts(store, chat.id), (m) => m.includes("started")))
    yield* runtime.setPaused(true)
    yield* Effect.sleep("150 millis")
    expect((yield* texts(store, chat.id)).at(-1)).toBe("started") // no report yet
    yield* runtime.setPaused(false)
    yield* until(() => Effect.map(texts(store, chat.id), (m) => m.some((x) => x.startsWith("heard:"))))
    const all = yield* texts(store, chat.id)
    expect(all.join("\n")).toContain("The part is ready")
    expect(all.join("\n")).not.toContain("ended without an answer")
  }))
})

// Writes a little, finishes a command, starts a read and another command, and never ends; asked to go on, it finishes.
const halfway = () => {
  const asked: string[] = []
  const engine = Layer.succeed(Engines, {
    run: (t) => {
      asked.push(t.messages.at(-1)!.text)
      const step = (id: string, kind: "run" | "read", title: string, end = false) => ({ type: "step" as const, step: { id, kind, title, detail: "", files: [], status: end ? "ok" as const : "running" as const, output: end ? "3 pass" : "" } })
      return asked.length > 1
        ? Stream.make<EngineEvent[]>({ type: "text", delta: " Done." }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        : Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "Testing." }, step("a", "run", "bun test"), step("a", "run", "bun test", true), step("b", "read", "Read a.ts"), step("c", "run", "bun run deploy")), Stream.never)
    }
  })
  return { asked, engine }
}
const watching = (chatId: string) =>
  Effect.gen(function* () {
    const now = { state: emptyChat as ChatState }
    yield* (yield* Runtime).subscribeChat(chatId).pipe(Stream.runForEach((e) => Effect.sync(() => { now.state = reduceChat(now.state, e) })), Effect.orDie, Effect.forkScoped)
    return now
  })
const begun = (now: { state: ChatState }) => until(() => Effect.sync(() => now.state.lives[0]?.steps.length === 3))
const stepsOf = (s: ChatState) => s.lives[0]!.steps.map((x) => [x.title, x.status])
const CUT_STEPS = [["bun test", "ok"], ["bun run deploy", "refused"]]

test("the reply stays on screen as paused, and goes on below what it had: the command cut midway is told, not run again blindly", () => {
  const { asked, engine } = halfway()
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, say } = yield* setup(["Ana"])
    const now = yield* watching(chat.id)
    yield* say("ship it")
    yield* begun(now)
    yield* runtime.setPaused(true)
    yield* until(() => Effect.sync(() => now.state.lives[0]?.paused === true))
    expect([now.state.lives[0]!.text, stepsOf(now.state)]).toEqual(["Testing.", CUT_STEPS])
    const reloaded = yield* watching(chat.id)
    yield* until(() => Effect.sync(() => reloaded.state.ready))
    expect(reloaded.state.lives[0]).toMatchObject({ text: "Testing.", paused: true })
    expect(stepsOf(reloaded.state)).toEqual(CUT_STEPS)
    yield* runtime.setPaused(false)
    yield* until(() => Effect.sync(() => now.state.lives.length === 0))
    expect(asked[1]).toContain("bun test -> ok: 3 pass")
    expect(asked[1]).toContain("bun run deploy -> refused: Stopped: the turn ended. It may or may not have taken effect")
    const reply = (yield* store.messages(chat.id)).at(-1)!
    expect([reply.text, reply.error, reply.steps.filter((s) => s.tool === "run").length]).toEqual(["Testing. Done.", null, 2])
    expect(now.state.pending).toBe(0)
  }))
})

test("Stop while paused ends that reply for good, with what it had; Resume doesn't bring it back", () => {
  const { asked, engine } = halfway()
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, chat, say } = yield* setup(["Ana"])
    const now = yield* watching(chat.id)
    yield* say("ship it")
    yield* begun(now)
    yield* runtime.setPaused(true)
    yield* until(() => Effect.sync(() => now.state.lives[0]?.paused === true))
    yield* runtime.interrupt(chat.id)
    yield* runtime.setPaused(false)
    yield* Effect.sleep("150 millis")
    expect(asked).toHaveLength(1)
    expect(now.state.lives).toEqual([])
    expect((yield* store.messages(chat.id)).at(-1)).toMatchObject({ text: "Testing.", error: "interrupted" })
  }))
})

test("paused, closed and opened again: still paused, and Resume goes on", async () => {
  const db = join(mkdtempSync(join(tmpdir(), "zorel-pause-")), "zorel.db")
  const { asked, engine } = halfway()
  const chatId = await runWith(engine, Effect.gen(function* () {
    const { runtime, chat, say } = yield* setup(["Ana"])
    const now = yield* watching(chat.id)
    yield* say("ship it")
    yield* begun(now)
    yield* runtime.setPaused(true)
    yield* until(() => Effect.sync(() => now.state.lives[0]?.paused === true))
    return chat.id
  }), db)
  await runWith(engine, Effect.gen(function* () {
    const [store, runtime] = [yield* Store, yield* Runtime]
    yield* Effect.sleep("100 millis")
    expect([runtime.paused(), asked.length]).toEqual([true, 1])
    yield* runtime.setPaused(false)
    yield* until(() => Effect.map(texts(store, chatId), (m) => m.at(-1) === "Testing. Done."))
  }), db)
})

test("a cut reply's next sentence is a new paragraph; the rest of a cut sentence just follows", () => {
  expect([seam("Step 1 done.", "Now step 2"), seam("Step 1 is", " done"), seam("Ste", "p 1"), seam("Done.\n", "Next"), seam("", "First")]).toEqual(["\n\n", "", "", "", ""])
})

test("closing Zorel with a command under way puts the turn back in the queue, and the next start goes on with it by itself", async () => {
  const db = join(mkdtempSync(join(tmpdir(), "zorel-close-")), "zorel.db")
  const { asked, engine } = halfway()
  const chatId = await runWith(engine, Effect.gen(function* () {
    const { chat, say } = yield* setup(["Ana"])
    const now = yield* watching(chat.id)
    yield* say("ship it")
    yield* begun(now)
    return chat.id
  }), db)
  await runWith(engine, Effect.gen(function* () {
    const store = yield* Store
    yield* until(() => Effect.map(texts(store, chatId), (m) => m.at(-1) === "Testing. Done."))
    expect(asked[1]).toContain("bun run deploy -> refused: Stopped: the turn ended.")
    expect(yield* store.preference("paused")).not.toBe("1")
  }), db)
})
