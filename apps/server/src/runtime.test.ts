// Phase 1 criteria (ARCHITECTURE §13): resend doesn't duplicate, interrupt keeps the partial,
// kill -9 mid-turn becomes `interrupted` with the partial text on the next boot.
import { Database } from "bun:sqlite"
import { Actor } from "./access/access"
import { expect, test } from "bun:test"
import { workingAgents } from "@zorel/contracts/chat-state"
import { type ChatEvent, type ChatStatus, ErrorCode } from "@zorel/contracts/events"
import { Deferred, Effect, Exit, Fiber, Layer, Logger, Option, Stream } from "effect"
import { TestClock } from "effect/testing"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { Accounts } from "./accounts/accounts"
import { Audit } from "./access/audit"
import { BrowserService } from "./browser/browser"
import { Busy, consolidate, mapEarlierFacts, NotFound } from "./memory/chat"
import { DataDir } from "./storage/data-dir"
import { type Repository, Store } from "./db"
import { Engines, type EngineEvent } from "./engines"
import { backupsOf, parseFailover, quietly, Runtime, replyTiming, RETRY, retryDelayMs, runawayGuard, worthContinuing, worthRetrying } from "./runtime"

RETRY.baseMs = 0 // a retry waits no time in tests
import { CONTINUE_PROMPT, parseSessionMaxContext, SESSION_MAX_CONTEXT_KEY, STEP_RESULT_CHARS } from "./runtime/policy"
import { Secrets } from "./secrets"
import { ASK_TOOL } from "./agents/team"
import { Tools } from "./connectors/tools"
import { Pricing } from "./accounts/pricing"
import { WebPush } from "./devices/web-push"
import { Workspace } from "./workspace/workspace"
import { Connections } from "./connectors/connections"

// Every chat needs an agent (spec 015): tests that don't care who answers get a plain one, on the chat's model.
const plainAgent = (store: Repository) => store.createAgent({ name: "Tester", instructions: "", model: "x/y" })

// Prices for tests (USD per million tokens): no network.
const PRICES = { anthropic: { "claude-sonnet-5-5": { cost: { input: 2, output: 10, cache_read: 0.1 }, family: "claude-sonnet", release_date: "2026-09-28" } } }

// Engine that sends "part" and then hangs: leaves time to interrupt.
const Hanging = Layer.succeed(Engines, {
  run: () => Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "part" }), Stream.never)
})
const Echo = Layer.succeed(Engines, {
  run: (t) => Stream.make<EngineEvent[]>({ type: "text", delta: `echo: ${t.messages.at(-1)!.text}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
})

// patch: replaces store methods (a write that fails, to see what a transaction leaves behind).
type StorePatch = (s: Repository) => Partial<Repository>
const layer = (dbPath: string, engines: Layer.Layer<Engines>, patch?: StorePatch) => {
  const store = patch ? Layer.provide(Layer.effect(Store, Effect.gen(function* () { const s = yield* Store; return { ...s, ...patch(s) } })), Store.layer(dbPath)) : Store.layer(dbPath)
  const base = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(engines, Tools.layer), Layer.provideMerge(Secrets.memory(), store)), DataDir.layer(join(tmpdir(), "zorel-rt")))
  return Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed(PRICES), Audit.layer, Connections.layer, BrowserService.layer), base))
}
const runWith = <A, E>(dbPath: string, engines: Layer.Layer<Engines>, f: Effect.Effect<A, E, Runtime | Store>, patch?: StorePatch) =>
  Effect.runPromise(Effect.scoped(f).pipe(Effect.provide(layer(dbPath, engines, patch))) as Effect.Effect<A>)

// Collects chat events until `until` says enough.
const collect = (chatId: string, until: (e: ChatEvent) => boolean) =>
  Effect.gen(function* () {
    const runtime = yield* Runtime
    const ready = yield* Deferred.make<void>()
    const events: ChatEvent[] = []
    const fiber = yield* runtime.subscribeChat(chatId).pipe(
      Stream.tap((e) => (e._tag === "snapshot" ? Deferred.succeed(ready, undefined) : Effect.sync(() => void events.push(e)))),
      Stream.takeUntil((e) => e._tag !== "snapshot" && until(e)),
      Stream.runDrain,
      Effect.forkChild
    )
    yield* Deferred.await(ready)
    return { events, done: Fiber.join(fiber).pipe(Effect.timeout("3 seconds")) }
  })

test("resending the same clientId returns the same turn and doesn't duplicate the message", () =>
  runWith(":memory:", Echo, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    const a = yield* runtime.send({ chatId: chat.id, clientId: "client-123", text: "hi" })
    const b = yield* runtime.send({ chatId: chat.id, clientId: "client-123", text: "hi" })
    expect(b.turnId).toBe(a.turnId)
    yield* c.done
    const msgs = yield* store.messages(chat.id)
    expect(msgs.map((m) => [m.role, m.text])).toEqual([["user", "hi"], ["assistant", "echo: hi"]])
    // per-turn metrics: start, first text and end recorded, in order
    const t = (yield* store.turnRow(a.turnId))!
    expect(t.startedAt! <= t.firstTokenAt! && t.firstTokenAt! <= t.endedAt!).toBe(true)
  })))

test("the artifact open beside the chat is kept on the turn it was sent with", () =>
  runWith(":memory:", Echo, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    const artifact = { artifactId: "a1", kind: "sheet", version: 2, label: "B2:D9", target: "B2:D9" } as const
    const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "client-art", text: "hi", artifact })
    yield* c.done
    expect((yield* store.turnRow(turnId))!.artifactContext).toEqual(artifact)
  })))

test("a turn's end is one write: a failing finishTurn leaves no reply and no model calls behind", () => {
  let failed = false
  return runWith(":memory:", Echo, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, () => false)
    const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" })
    for (let i = 0; i < 300 && !failed; i++) yield* Effect.sleep("10 millis")
    expect(failed).toBe(true)
    yield* Effect.sleep("50 millis")
    expect((yield* store.messages(chat.id)).map((m) => m.role)).toEqual(["user"])
    expect(yield* store.modelCallsOf([turnId])).toEqual([])
    expect(c.events.some((e) => e._tag === "turn-completed")).toBe(false) // nothing said about a write that didn't land
  }), (s) => ({ finishTurn: () => Effect.andThen(Effect.sync(() => {
    failed = true
  }), Effect.die("disk full")) }))
})

test("queueing a message's recipients is one write: a failing enqueue leaves no turn queued and the chain as it was", () => {
  let calls = 0
  return runWith(":memory:", Echo, Effect.gen(function* () {
    const { store, runtime, chat } = yield* steerSetup
    const before = yield* store.chainOf(chat.id)
    yield* Effect.sleep("5 millis")
    const exit = yield* Effect.exit(runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "@lee @bee both" }))
    expect(Exit.isFailure(exit)).toBe(true)
    expect(calls).toBe(2)
    expect(yield* store.activeTurns(chat.id)).toEqual([])
    expect(yield* store.chainOf(chat.id)).toEqual(before)
  }), (s) => ({ enqueueTurn: (input) => (++calls === 2 ? Effect.die("disk full") : s.enqueueTurn(input)) }))
})

test("interrupting keeps the partial text and emits interrupted", () =>
  runWith(":memory:", Hanging, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "interrupted")
    yield* runtime.send({ chatId: chat.id, clientId: "client-456", text: "hi" })
    // waits for the first text before interrupting
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
    yield* runtime.interrupt(chat.id)
    yield* c.done
    const last = c.events.at(-1)!
    expect(last._tag).toBe("interrupted")
    const msgs = yield* store.messages(chat.id)
    expect(msgs.at(-1)).toMatchObject({ role: "assistant", text: "part" })
    expect(msgs.at(-1)!.error).toBeTruthy()
  })))

// A routine's run waits for its turn's end: cancelled before it started, the turn has to say so too.
test("a reply cancelled while it waits in the queue tells whoever waits for its end", () =>
  runWith(":memory:", Hanging, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const ended = yield* Effect.forkChild(runtime.finished.pipe(Stream.filter((t) => t.clientId === "waits"), Stream.runHead))
    const c = yield* collect(chat.id, (e) => e._tag === "text")
    yield* runtime.send({ chatId: chat.id, clientId: "works", text: "one" })
    yield* c.done
    const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "waits", text: "two" })
    yield* runtime.interrupt(chat.id, turnId)
    expect(Option.getOrUndefined(yield* Fiber.join(ended).pipe(Effect.timeout("3 seconds")))).toMatchObject({ turnId, state: "interrupted", messageId: null })
    yield* runtime.interrupt(chat.id)
  })))

// The turn ends while its tool waits for the person: the tool stops there, and nothing of it is left open.
test("a tool still at work when its turn is interrupted stops: its step closes, its card goes, and it hears why", () => {
  let heard: unknown
  const Asking = Layer.succeed(Engines, {
    run: (t) =>
      Stream.fromEffect(
        Effect.promise(async () => {
          heard = await t.tools!.call(ASK_TOOL.name, { question: "Which port?" })
          return { type: "done", usage: { inputTokens: 0, outputTokens: 0 } } satisfies EngineEvent
        })
      )
  })
  return runWith(":memory:", Asking, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "interrupted")
    const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "ask-and-stop", text: "hi" })
    while (!(yield* store.openApprovals()).length) yield* Effect.sleep("10 millis")
    yield* runtime.interrupt(chat.id)
    yield* c.done
    for (let i = 0; i < 100 && !heard; i++) yield* Effect.sleep("10 millis")
    expect(heard).toMatchObject({ isError: true, content: [{ text: "Stopped: the turn ended." }] })
    expect(yield* store.openApprovals()).toEqual([])
    expect((yield* store.stepsOf([turnId])).map((s) => [s.title, s.status])).toEqual([["Which port?", "refused"]])
  }))
})

// The chat rests "failed" after a failed last turn (the sidebar says so until the next turn), idle after a good one.
const Failing = Layer.succeed(Engines, { run: () => Stream.make<EngineEvent[]>({ type: "error", message: "upstream timed out" }) })
const restingState = (engines: Layer.Layer<Engines>) =>
  runWith(":memory:", engines, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "status" && e.status.state !== "running")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" })
    yield* c.done
    const last = c.events.filter((e) => e._tag === "status").at(-1)
    return last?._tag === "status" ? last.status.state : undefined
  }))
test("a failed last turn leaves the chat failed, a good one leaves it idle", async () => {
  expect(await restingState(Failing)).toBe("failed")
  expect(await restingState(Echo)).toBe("idle")
})

// Text, a step, more text, all inside one 100 ms batch: the step is saved where the text stood when it began, and the
// live view gets the first words before the step (the chat lays the reply out in that order).
const Interleaved = Layer.succeed(Engines, {
  run: () => {
    const step = { id: "s1", kind: "run" as const, title: "Run the tests", detail: "bun test", files: [] }
    return Stream.make<EngineEvent[]>(
      { type: "text", delta: "Let me check." },
      { type: "step", step: { ...step, status: "running", output: "" } },
      { type: "step", step: { ...step, status: "ok", output: "1 pass" } },
      { type: "text", delta: " All green." },
      { type: "done", usage: { inputTokens: 1, outputTokens: 1 } }
    )
  }
})
test("a step keeps where the reply's text stood when it began, and goes out after the words before it", () =>
  runWith(":memory:", Interleaved, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" })
    yield* c.done
    const order = c.events.flatMap((e) => (e._tag === "text" ? [`text:${e.delta}`] : e._tag === "step-started" ? ["step"] : []))
    expect(order).toEqual(["text:Let me check.", "step", "text: All green."])
    const reply = (yield* store.messages(chat.id)).at(-1)!
    expect(reply.text).toBe("Let me check. All green.")
    expect(reply.steps.find((s) => s.tool === "run")?.at).toBe("Let me check.".length)
  })))

test("kill -9 mid-turn: on the next boot the turn becomes interrupted with the partial text", async () => {
  const dir = join(tmpdir(), `zorel-rt-${crypto.randomUUID()}`)
  mkdirSync(dir)
  const path = join(dir, "zorel.db")
  // First life: a turn stays `running` with partial text saved (as if the process died here).
  const chatId = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
        const t = yield* store.enqueueTurn({ chatId: chat.id, agentId: null, model: "x/y", clientId: "client-789", depth: 0 })
        yield* store.startTurn(t.id)
        // Two earlier restarts already resumed it (spec 047): the third crash leaves it interrupted, as before.
        yield* store.requeueTurn(t.id)
        yield* store.startTurn(t.id)
        yield* store.requeueTurn(t.id)
        yield* store.startTurn(t.id)
        yield* store.savePartial(t.id, "halfway")
        return chat.id
      })
    ).pipe(Effect.provide(Store.layer(path)))
  )
  // Second life: the runtime boots and recovers.
  await runWith(path, Echo, Effect.gen(function* () {
    const store = yield* Store
    expect(yield* store.turnsIn("running")).toEqual([])
    const [turn] = yield* store.turnsIn("interrupted")
    expect(turn!.error).toBe("server_restarted")
    const msgs = yield* store.messages(chatId)
    expect(msgs.at(-1)).toMatchObject({ role: "assistant", text: "halfway" })
  }))
})

// Spec 047 item 1: boot recovery resumes a turn only when nothing uncertain was cut mid-flight.
type Crash = { steps?: ReadonlyArray<{ kind: "read" | "edit" | "run" | "tool" | "search" | "delegate"; status: "running" | "ok" | "error"; args?: string; output?: string }>; resumes?: number }
const crashedTurn = async (path: string, c: Crash) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
        yield* store.addMessage({ chatId: chat.id, role: "user", agentId: null, text: "refactor the parser", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
        const t = yield* store.enqueueTurn({ chatId: chat.id, agentId: null, model: "x/y", clientId: "client-crash", depth: 0 })
        for (let i = 0; i <= (c.resumes ?? 0); i++) {
          yield* store.startTurn(t.id)
          if (i < (c.resumes ?? 0)) yield* store.requeueTurn(t.id)
        }
        yield* store.savePartial(t.id, "halfway")
        for (const s of c.steps ?? []) {
          const row = yield* store.addStep({ turnId: t.id, kind: s.kind, title: `${s.kind} step`, tool: s.kind, args: s.args ?? s.kind, files: [], status: "running" })
          if (s.status !== "running") yield* store.finishStep(row, { status: s.status, output: s.output ?? "" })
        }
        return { chatId: chat.id, turnId: t.id }
      })
    ).pipe(Effect.provide(Store.layer(path)))
  )
const recorder = () => {
  const seen: string[][] = []
  const engine = Layer.succeed(Engines, {
    run: (t) => {
      seen.push(t.messages.map((m) => m.text))
      return Stream.make<EngineEvent[]>({ type: "text", delta: " and done" }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
    }
  })
  return { seen, engine }
}
const bootAfterCrash = async (c: Crash, before?: (store: Repository) => Effect.Effect<void>) => {
  const dir = join(tmpdir(), `zorel-rt-${crypto.randomUUID()}`)
  mkdirSync(dir)
  const path = join(dir, "zorel.db")
  const { chatId, turnId } = await crashedTurn(path, c)
  if (before) await Effect.runPromise(Effect.scoped(Effect.gen(function* () { yield* before(yield* Store) })).pipe(Effect.provide(Store.layer(path))))
  const { seen, engine } = recorder()
  return await runWith(path, engine, Effect.gen(function* () {
    const store = yield* Store
    yield* Effect.sleep("300 millis") // the resumed turn runs through the worker
    return { seen, steps: yield* store.stepRowsOf(turnId), row: (yield* store.turnRow(turnId))!, messages: yield* store.messages(chatId) }
  }))
}

test("crash resume: text and finished steps resume, the engine is told what ran and the request is not re-sent", async () => {
  const r = await bootAfterCrash({ steps: [{ kind: "read", status: "ok", args: "src/parser.ts", output: "file body" }, { kind: "edit", status: "ok", args: "src/parser.ts", output: "edited" }, { kind: "read", status: "running", args: "src/lexer.ts" }] })
  expect(r.row).toMatchObject({ state: "completed", resumes: 1 })
  const reply = r.messages.at(-1)!
  expect(reply.text).toBe("halfway and done")
  expect(reply.steps.map((s) => s.tool).filter((t) => t !== "reply")).toEqual(["read", "edit"]) // finished ones stay with the reply; the cut read is not listed
  const prompt = r.seen[0]!
  expect(prompt.filter((m) => m.includes("refactor the parser"))).toHaveLength(1) // history only
  const last = prompt.at(-1)!
  expect(last).toContain("You were cut off")
  expect(last).toContain("- read: src/parser.ts -> ok: file body")
  expect(last).toContain("- edit: src/parser.ts -> ok: edited")
  expect(last).not.toContain("lexer")
  expect(r.steps.some((x) => x.status === "running" || x.status === "waiting")).toBe(false) // the cut read is closed, not left running
  expect(last).not.toContain("refactor the parser")
  expect(last).toContain("halfway")
  expect(last).not.toBe(CONTINUE_PROMPT)
})

for (const kind of ["edit", "run", "tool", "delegate"] as const)
  test(`crash resume: a ${kind} step cut mid-flight stays interrupted and nothing runs again`, async () => {
    const r = await bootAfterCrash({ steps: [{ kind, status: "running" }] })
    expect(r.row).toMatchObject({ state: "interrupted", error: "server_restarted", resumes: 0 })
    expect(r.seen).toEqual([])
    expect(r.messages.at(-1)).toMatchObject({ role: "assistant", text: "halfway" })
  })

test("crash resume: a turn resumed twice already stays interrupted on the third crash", async () => {
  const r = await bootAfterCrash({ resumes: 2 })
  expect(r.row).toMatchObject({ state: "interrupted", resumes: 2 })
  expect(r.seen).toEqual([])
})

test("crash resume: a paused boot leaves the turn queued and starts nothing", async () => {
  const r = await bootAfterCrash({}, (store) => store.setPreference("paused", "1"))
  expect(r.row).toMatchObject({ state: "queued", resumes: 1 })
  expect(r.seen).toEqual([])
})

// Fake native-session engine: records how many sessions opened and what each turn received.
const sessionLog = { opened: [] as string[], prompts: [] as string[], interrupts: 0, homes: [] as Array<string | null | undefined>, efforts: [] as unknown[] }
const Sessions = Layer.succeed(Engines, {
  run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
  hasSession: () => true,
  open: (o) => {
    sessionLog.opened.push(o.system)
    sessionLog.homes.push(o.account?.home)
    return Effect.succeed({
      alive: () => true,
      close: Effect.void,
      turn: (input) => {
        sessionLog.prompts.push(input.prompt)
        sessionLog.efforts.push(input.effort)
        if (input.prompt.includes("slow"))
          return Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "part" }), Stream.never).pipe(
            Stream.onExit((exit) => Effect.sync(() => void (Exit.hasInterrupts(exit) && sessionLog.interrupts++)))
          )
        return Stream.make<EngineEvent[]>({ type: "text", delta: "ok" }, { type: "done", usage: { inputTokens: input.prompt.includes("big") ? 70_000 : 1, outputTokens: 1 } })
      }
    })
  }
})

test("native session: opens once, later turns send only what is new, a stable-context change reopens with the checkpoint", () =>
  runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku" })
    const turnOnce = (text: string) =>
      Effect.gen(function* () {
        const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
        yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text })
        yield* c.done
      })
    yield* turnOnce("first")
    yield* turnOnce("second")
    expect(sessionLog.opened).toHaveLength(1)
    expect(sessionLog.prompts[0]).toContain("first")
    expect(sessionLog.prompts[1]).toContain("second")
    expect(sessionLog.prompts[1]).not.toContain("first") // the session already has it

    // A new memory doesn't reopen it (that would resend the whole history): it comes as a note with the turn.
    const m = (yield* store.addMemory({ scope: "user", text: "Prefere respostas curtas", state: "active", origin: "manual", chatId: null }))!
    yield* turnOnce("third")
    expect(sessionLog.opened).toHaveLength(1)
    expect(sessionLog.prompts[2]).toContain("- New: Prefere respostas curtas")
    expect(sessionLog.prompts[2]).not.toContain("first")
    // Forgotten again: nothing left to tell (the session never had it in its prompt).
    yield* store.updateMemory(m.id, { state: "forgotten" })
    yield* turnOnce("fourth")
    expect(sessionLog.prompts[3]).not.toContain("Prefere")

    // Grown past SESSION_MAX_CONTEXT: the next turn starts a fresh session with the checkpoint.
    yield* turnOnce("big")
    yield* turnOnce("fifth")
    expect(sessionLog.opened).toHaveLength(2)
    expect(sessionLog.prompts.at(-1)).toContain("first")

    // A change of what the session is tied to (a pinned page, a new tool) reopens it too.
    const page = yield* store.savePage({ scope: "user", title: "Style guide", body: "Short." })
    yield* store.pinPage(page.id, true)
    yield* turnOnce("sixth")
    expect(sessionLog.opened).toHaveLength(3)
    expect(sessionLog.opened[2]).toContain("Style guide")
  })))

test("session max context: a preference changes the limit from the next turn on", () =>
  runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku" })
    const turnOnce = (text: string) =>
      Effect.gen(function* () {
        const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
        yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text })
        yield* c.done
      })
    const before = sessionLog.opened.length
    // The fake reports 70 000 input tokens for a prompt with "big" in it.
    yield* store.setPreference(SESSION_MAX_CONTEXT_KEY, "100000")
    yield* turnOnce("big")
    yield* turnOnce("small") // 70 000 is under 100 000: the same session goes on
    expect(sessionLog.opened.length - before).toBe(1)
    yield* turnOnce("big")
    yield* store.setPreference(SESSION_MAX_CONTEXT_KEY, "50000")
    yield* turnOnce("small") // now 70 000 is past 50 000: the next turn starts a fresh session
    expect(sessionLog.opened.length - before).toBe(2)
  })))

test("session max context: the default is 60 000, the range is 8 000 to 400 000, a bad value falls back with a warning", async () => {
  const lines: string[] = []
  const capture = Logger.formatLogFmt.pipe(Logger.map((l) => lines.push(l)))
  const at = (stored: string | undefined) => Effect.runPromise(parseSessionMaxContext(stored).pipe(Effect.provide(Logger.layer([capture]))))
  expect(await at(undefined)).toBe(60_000)
  expect(await at("")).toBe(60_000)
  expect(await at(" 90000 ")).toBe(90_000)
  expect(await at("150000.9")).toBe(150_000)
  expect(await at("1")).toBe(8_000)
  expect(await at("-5")).toBe(8_000)
  expect(await at("9000000")).toBe(400_000)
  expect(lines).toEqual([]) // numbers, even out of range, are not warned about
  expect(await at("lots")).toBe(60_000)
  expect(await at("Infinity")).toBe(60_000)
  expect(lines).toHaveLength(2)
  expect(lines[0]).toContain("session context limit")
})

test("native session: interrupting stops the turn but keeps the session", () =>
  runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku" })
    const before = sessionLog.opened.length
    const c = yield* collect(chat.id, (e) => e._tag === "interrupted")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "slow" })
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
    yield* runtime.interrupt(chat.id)
    yield* c.done
    expect(sessionLog.interrupts).toBe(1)
    const d = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "again" })
    yield* d.done
    expect(sessionLog.opened.length - before).toBe(1) // same session after the interrupt
    expect(sessionLog.prompts.at(-1)).not.toContain("slow") // the partial reply is already in the session
  })))

// Two agents, each with a session that can take a steer. A prompt ending in "slow" says "part @bee" and hangs (a turn to
// stop); any other finishes with "ok:<who>". `steered` records what each session took mid-turn.
const Steering = (steered: Array<[string, string]>, started: string[]) =>
  Layer.succeed(Engines, {
    run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
    hasSession: () => true,
    open: (o) => {
      const who = o.system.includes("You are Bee") ? "bee" : "lee"
      return Effect.succeed({
        alive: () => true,
        close: Effect.void,
        steer: (text: string) => Effect.sync(() => {
          steered.push([who, text])
          return true
        }),
        turn: (input) => {
          started.push(who)
          if (input.prompt.trimEnd().endsWith("slow")) return Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "part @bee please" }), Stream.never) // only the last message counts: a new session's prompt carries the history
          return Stream.make<EngineEvent[]>({ type: "text", delta: `ok:${who}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        }
      })
    }
  })

const steerSetup = Effect.gen(function* () {
  const store = yield* Store
  const runtime = yield* Runtime
  const lee = yield* store.createAgent({ name: "Lee", instructions: "I am Lee", model: "claude-cli/haiku" })
  const bee = yield* store.createAgent({ name: "Bee", instructions: "I am Bee", model: "claude-cli/haiku" })
  const chat = yield* store.createChat({ projectId: null, agentIds: [lee.id, bee.id], model: "claude-cli/haiku" })
  return { store, runtime, lee, bee, chat }
})
// Starts Lee on a turn that hangs and waits until it has said something.
const leeBusy = (chatId: string) =>
  Effect.gen(function* () {
    const runtime = yield* Runtime
    const c = yield* collect(chatId, () => false)
    yield* runtime.send({ chatId, clientId: crypto.randomUUID(), text: "@lee slow" })
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
  })
const waitFor = (ok: () => Effect.Effect<boolean, never, Store | Runtime>) =>
  Effect.gen(function* () {
    for (let i = 0; i < 300; i++) {
      if (yield* ok()) return
      yield* Effect.sleep("10 millis")
    }
    throw new Error("timed out")
  })

test("steer: a message for the agent that is working goes into its reply; the others it names are queued", () => {
  const steered: Array<[string, string]> = []
  return runWith(":memory:", Steering(steered, []), Effect.gen(function* () {
    const { store, runtime, chat, bee } = yield* steerSetup
    yield* leeBusy(chat.id)
    // No one named: the lead (Lee) is the recipient, and Lee is the one running.
    expect(yield* runtime.steer(chat.id, "keep going")).toEqual({ joined: true })
    expect(steered).toEqual([["lee", "keep going"]])
    expect((yield* store.messages(chat.id)).at(-1)).toMatchObject({ role: "user", text: "keep going" })
    // Naming Bee too: it joins Lee's reply, and Bee gets a turn of its own, behind it.
    expect(yield* runtime.steer(chat.id, "@lee @bee both")).toEqual({ joined: true })
    expect(steered.at(-1)).toEqual(["lee", "@lee @bee both"])
    expect((yield* store.activeTurns(chat.id)).filter((t) => t.state === "queued").map((t) => t.agentId)).toEqual([bee.id])
    yield* runtime.interrupt(chat.id)
  }))
})

test("steer: a message for another agent leaves the running reply alone; that agent answers at the same time", () => {
  const steered: Array<[string, string]> = []
  const started: string[] = []
  return runWith(":memory:", Steering(steered, started), Effect.gen(function* () {
    const { store, runtime, chat, lee } = yield* steerSetup
    yield* leeBusy(chat.id)
    expect(yield* runtime.steer(chat.id, "@bee do it")).toEqual({ joined: false })
    expect(steered).toEqual([]) // Lee's reply wasn't the recipient's: nothing went into it
    yield* waitFor(() => Effect.map(store.messages(chat.id), (m) => m.some((x) => x.text === "ok:bee")))
    // Bee answered while Lee is still at work (spec 016): only the recipients are touched.
    expect((yield* store.activeTurns(chat.id)).filter((t) => t.state === "running").map((t) => t.agentId)).toEqual([lee.id])
    expect(started).toEqual(["lee", "bee"])
    yield* runtime.interrupt(chat.id)
  }))
})

test("two agents called by one message work at the same time; Stop on one reply leaves the other", () => {
  const started: string[] = []
  return runWith(":memory:", Steering([], started), Effect.gen(function* () {
    const { store, runtime, chat, lee, bee } = yield* steerSetup
    const c = yield* collect(chat.id, () => false)
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "@lee @bee slow" })
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.filter((t) => t.state === "running").length === 2))
    expect(new Set(started)).toEqual(new Set(["lee", "bee"]))
    // The chat's status names both at work.
    yield* waitFor(() => Effect.succeed(c.events.some((e) => e._tag === "status" && (e.status.agentIds?.length ?? 0) === 2)))
    const leeTurn = (yield* store.activeTurns(chat.id)).find((t) => t.agentId === lee.id)!
    yield* runtime.interrupt(chat.id, leeTurn.id)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.map((t) => t.agentId).join() === bee.id))
    yield* runtime.interrupt(chat.id)
  }))
})

test("send now: a message of yours runs before the hand-offs already queued", () => {
  const started: string[] = []
  return runWith(":memory:", Steering([], started), Effect.gen(function* () {
    const { store, runtime, chat, bee } = yield* steerSetup
    yield* leeBusy(chat.id)
    // Three replies the agents handed to Bee are waiting (depth > 0).
    for (let i = 0; i < 3; i++) yield* store.enqueueTurn({ chatId: chat.id, agentId: bee.id, model: "claude-cli/haiku", clientId: null, depth: 1 })
    expect(yield* runtime.steer(chat.id, "@bee now")).toEqual({ joined: false })
    yield* waitFor(() => Effect.map(store.turnsIn("completed"), (c) => c.filter((t) => t.agentId === bee.id).length === 4))
    const order = (yield* store.turnsIn("completed")).filter((t) => t.agentId === bee.id).sort((x, y) => (x.startedAt ?? 0) - (y.startedAt ?? 0))
    expect(order.map((t) => t.depth)).toEqual([0, 1, 1, 1]) // yours first, then the hand-offs
    yield* runtime.interrupt(chat.id)
  }))
})

test("steer: with two agents at work, a message for one joins that reply only", () => {
  const steered: Array<[string, string]> = []
  return runWith(":memory:", Steering(steered, []), Effect.gen(function* () {
    const { store, runtime, chat, lee, bee } = yield* steerSetup
    const c = yield* collect(chat.id, () => false)
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "@lee @bee slow" })
    // Both replies are streaming (so each can take a steer): each one's text has come in.
    yield* waitFor(() => Effect.succeed(c.events.filter((e) => e._tag === "text").length >= 2))
    expect(yield* runtime.steer(chat.id, "@bee also this")).toEqual({ joined: true })
    expect(steered).toEqual([["bee", "@bee also this"]]) // Lee's reply got nothing
    const running = (yield* store.activeTurns(chat.id)).filter((t) => t.state === "running").map((t) => t.agentId)
    expect(new Set(running)).toEqual(new Set([lee.id, bee.id])) // both replies still at work
    expect(c.events.some((e) => e._tag === "interrupted")).toBe(false)
    yield* runtime.interrupt(chat.id)
  }))
})

test("steer: a message for a busy agent waits ahead of the hand-offs queued for it", () =>
  runWith(":memory:", HangThenEcho, Effect.gen(function* () {
    hangs.calls = 0
    const store = yield* Store
    const runtime = yield* Runtime
    const agent = yield* plainAgent(store)
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "long job" })
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.some((t) => t.state === "running")))
    for (let i = 0; i < 2; i++) yield* store.enqueueTurn({ chatId: chat.id, agentId: agent.id, model: "x/y", clientId: null, depth: 1 })
    expect(yield* runtime.steer(chat.id, "now")).toEqual({ joined: false })
    expect((yield* store.queuedTurns(chat.id)).map((t) => t.depth)).toEqual([0, 1, 1]) // yours first, the hand-offs after
    const running = (yield* store.activeTurns(chat.id)).find((t) => t.state === "running")!
    yield* runtime.interrupt(chat.id, running.id)
    yield* waitFor(() => Effect.map(store.turnsIn("completed"), (ts) => ts.filter((t) => t.agentId === agent.id).length === 3))
    const order = (yield* store.turnsIn("completed")).filter((t) => t.agentId === agent.id).sort((x, y) => (x.startedAt ?? 0) - (y.startedAt ?? 0))
    expect(order.map((t) => t.depth)).toEqual([0, 1, 1])
  })))

test("queuedTurns: your messages go first, each group in order; a wrap-up or a task result waits behind what it awaits", () =>
  runWith(":memory:", Echo, Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const add = (depth: number) => store.enqueueTurn({ chatId: chat.id, agentId: null, model: "x/y", clientId: null, depth })
    const chained = [yield* add(2), yield* add(1)]
    const mine = [yield* add(0), yield* add(0)]
    const order = (yield* store.queuedTurns(chat.id)).map((t) => t.id)
    expect(order).toEqual([mine[0]!.id, mine[1]!.id, chained[0]!.id, chained[1]!.id])
  })))

test("accounts: the chat's account reaches the session as its login folder; switching accounts opens a new session", () =>
  runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    yield* store.ensureAccount({ id: "work", label: "Claude work", kind: "subscription", provider: "claude", home: "/tmp/zorel-acc-work", secret: null, baseUrl: null, identity: null })
    yield* store.ensureAccount({ id: "cdx", label: "Codex 2", kind: "subscription", provider: "codex", home: "/tmp/zorel-acc-cdx", secret: null, baseUrl: null, identity: null })
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku", accountId: "work", modelPinned: true })
    const turnOnce = (text: string) =>
      Effect.gen(function* () {
        const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
        const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text })
        yield* c.done
        return (yield* store.turnRow(turnId))!
      })
    const before = sessionLog.opened.length
    const t1 = yield* turnOnce("a")
    expect(t1.accountId).toBe("work")
    expect(sessionLog.homes.at(-1)).toBe("/tmp/zorel-acc-work")
    // An account of another provider doesn't apply: falls back to Claude's default (the CLI's own login).
    yield* store.updateChat(chat.id, { accountId: "cdx" })
    yield* turnOnce("b")
    expect(sessionLog.opened.length - before).toBe(2) // new account, new session
    expect(sessionLog.homes.at(-1)).toBeNull()
  })))

// Fake session that supports steering: a "slow" turn waits until it is steered, then finishes with it.
const Steerable = Layer.succeed(Engines, {
  run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
  hasSession: () => true,
  open: () => {
    let steered: ((text: string) => void) | undefined
    return Effect.succeed({
      alive: () => true,
      close: Effect.void,
      steer: (text) => Effect.sync(() => {
        if (!steered) return false
        steered(text)
        return true
      }),
      turn: (input) =>
        input.prompt.includes("slow")
          ? Stream.concat(
              Stream.make<EngineEvent[]>({ type: "text", delta: "part" }),
              Stream.fromEffect(Effect.promise(() => new Promise<string>((r) => { steered = r }))).pipe(
                Stream.flatMap((t) => Stream.make<EngineEvent[]>({ type: "text", delta: ` + ${t}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })),
                Stream.ensuring(Effect.sync(() => { steered = undefined }))
              )
            )
          : Stream.make<EngineEvent[]>({ type: "text", delta: "ok" }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
    })
  }
})

test("steering: joins the running turn when the session can; otherwise it becomes the next turn", () =>
  runWith(":memory:", Steerable, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "codex-cli/default" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "slow" })
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
    yield* runtime.steer(chat.id, "use src")
    yield* c.done
    const msgs = yield* store.messages(chat.id)
    expect(msgs.map((m) => [m.role, m.text])).toEqual([["user", "slow"], ["user", "use src"], ["assistant", "part + use src"]])
    expect(yield* store.activeTurns(chat.id)).toEqual([]) // nothing extra queued

    // No turn running: the correction is just the next turn.
    const d = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.steer(chat.id, "and now?")
    yield* d.done
    expect((yield* store.messages(chat.id)).at(-1)).toMatchObject({ role: "assistant", text: "ok" })
  })))

// No steering in the engine: the first call hangs after "part"; later ones answer.
const hangs = { calls: 0 }
const HangThenEcho = Layer.succeed(Engines, {
  run: (t) =>
    hangs.calls++ === 0
      ? Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "part" }), Stream.never)
      : Stream.make<EngineEvent[]>({ type: "text", delta: `echo: ${t.messages.at(-1)!.text}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
})

test("steering without engine support: the message waits for the running reply; nothing is stopped", () =>
  runWith(":memory:", HangThenEcho, Effect.gen(function* () {
    hangs.calls = 0
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "long job" })
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
    expect(yield* runtime.steer(chat.id, "do this now")).toEqual({ joined: false })
    expect(c.events.some((e) => e._tag === "interrupted")).toBe(false) // the running reply goes on
    const turns = yield* store.activeTurns(chat.id)
    expect(turns.filter((t) => t.state === "running")).toHaveLength(1)
    expect((yield* store.queuedTurns(chat.id)).map((t) => t.depth)).toEqual([0])
    yield* runtime.interrupt(chat.id, turns.find((t) => t.state === "running")!.id) // Stop is what ends it; the message goes next
    yield* waitFor(() => Effect.map(store.messages(chat.id), (m) => m.some((x) => x.role === "assistant" && x.text.startsWith("echo"))))
    expect(c.events.filter((e) => e._tag === "interrupted")).toHaveLength(1)
  })))

test("Stop with no turn named stops the reply but keeps your message already sent, which runs next", () =>
  runWith(":memory:", HangThenEcho, Effect.gen(function* () {
    hangs.calls = 0
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "long job" })
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
    yield* runtime.steer(chat.id, "my message, sent while it works")
    expect((yield* store.queuedTurns(chat.id)).map((t) => t.depth)).toEqual([0])
    yield* runtime.interrupt(chat.id) // Stop, with no turn named
    expect((yield* store.queuedTurns(chat.id)).map((t) => t.depth)).toEqual([0]) // still queued: not deleted
    yield* waitFor(() => Effect.map(store.messages(chat.id), (m) => m.some((x) => x.role === "assistant" && x.text.startsWith("echo"))))
    expect(c.events.filter((e) => e._tag === "interrupted")).toHaveLength(1) // only the running reply was stopped
  })))

// Stop on what the person sees at work although no engine runs yet: it never starts, and a message behind it still does.
test("Stop reaches a reply that is still opening; your next message runs", async () => {
  const slow = <A,>(work: Effect.Effect<A>) => Effect.andThen(Effect.sleep("150 millis"), work)
  const openings: ReadonlyArray<readonly [string, string | null, StorePatch]> = [
    ["queued", null, (s) => ({ startTurn: (id, tree) => slow(s.startTurn(id, tree)) })], // its checkpoint
    ["running", "", (s) => ({ agentTokensSince: (id, since) => slow(s.agentTokensSince(id, since)) })] // its budget
  ]
  for (const [state, text, patch] of openings)
    for (const named of [false, true])
      await runWith(":memory:", Echo, Effect.gen(function* () {
        const [store, runtime] = [yield* Store, yield* Runtime]
        const a = yield* plainAgent(store)
        yield* store.updateAgent(a.id, { tokenBudget: 1_000_000 })
        const chat = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
        const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "one", text: "one" })
        yield* waitFor(() => Effect.map(store.turnRow(turnId), (t) => t?.state === state))
        yield* runtime.send({ chatId: chat.id, clientId: "two", text: "two" })
        yield* Effect.sleep("40 millis")
        yield* runtime.interrupt(chat.id, named ? turnId : undefined)
        yield* waitFor(() => Effect.map(store.messages(chat.id), (m) => m.some((x) => x.text === "echo: two")))
        const messages = yield* store.messages(chat.id)
        expect([(yield* store.turnRow(turnId))!.state, messages.some((m) => m.text === "echo: one")]).toEqual(["interrupted", false])
        expect(messages.find((m) => m.turnId === turnId)?.text ?? null).toBe(text) // nothing begun: no empty reply
      }), patch)
})
test("Stop on a chat waiting for a free slot takes it out of the line: nothing of it runs when the slot frees", async () => {
  for (const named of [false, true])
    await runWith(":memory:", Hanging, Effect.gen(function* () {
      const [store, runtime] = [yield* Store, yield* Runtime]
      const chatOf = Effect.gen(function* () { return yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" }) })
      const [a, b, c] = [yield* chatOf, yield* chatOf, yield* chatOf]
      yield* runtime.setMaxRunning(1)
      const say = (chatId: string) => Effect.map(runtime.send({ chatId, clientId: crypto.randomUUID(), text: "hi" }), (r) => r.turnId)
      const state = (id: string) => Effect.map(store.turnRow(id), (t) => t?.state)
      const first = yield* say(a.id)
      yield* waitFor(() => Effect.map(state(first), (s) => s === "running"))
      const [second, third] = [yield* say(b.id), yield* say(c.id)]
      yield* Effect.sleep("40 millis")
      expect(runtime.busy(b.id)).toBe(true)
      yield* runtime.interrupt(b.id, named ? second : undefined)
      expect([yield* state(second), runtime.busy(b.id)]).toEqual(["interrupted", false])
      yield* runtime.interrupt(a.id)
      yield* waitFor(() => Effect.map(state(third), (s) => s === "running")) // the next in line, not the stopped one
      yield* runtime.interrupt(c.id)
      expect(yield* store.messages(b.id)).toHaveLength(1)
    }))
})
test("Stop while an @team call's teammate is being picked: nobody answers, and the chat is at rest at once", () => {
  const Picking = Layer.succeed(Engines, { run: (t) => (t.messages.at(-1)!.text.startsWith("You route a message") ? Stream.never : Stream.make<EngineEvent[]>({ type: "text", delta: "on it" }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })) })
  return runWith(":memory:", Picking, Effect.gen(function* () {
    const [store, runtime] = [yield* Store, yield* Runtime]
    const [a, b] = [yield* plainAgent(store), yield* store.createAgent({ name: "Helper", instructions: "", model: "x/y" })]
    const chat = yield* store.createChat({ projectId: null, agentIds: [a.id, b.id], model: "x/y" })
    yield* store.createTeam({ name: "Squad", projectId: null, agentIds: [a.id, b.id] })
    const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "team", text: "@squad go" })
    yield* waitFor(() => Effect.sync(() => runtime.busy(chat.id)))
    yield* runtime.interrupt(chat.id)
    yield* waitFor(() => Effect.sync(() => !runtime.busy(chat.id)))
    expect([(yield* store.turnRow(turnId))!.state, (yield* store.messages(chat.id)).length]).toEqual(["interrupted", 1])
  }))
})
test("steering with images: the message waits as the next turn; the running turn is not stopped", () =>
  runWith(":memory:", Steerable, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "codex-cli/default" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "slow" })
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
    expect(yield* runtime.steer(chat.id, "look at this", ["no-such-attachment"])).toEqual({ joined: false })
    expect(c.events.some((e) => e._tag === "interrupted")).toBe(false)
    const running = (yield* store.activeTurns(chat.id)).find((t) => t.state === "running")!
    expect((yield* store.queuedTurns(chat.id))).toHaveLength(1)
    yield* runtime.interrupt(chat.id, running.id) // Stop ends the running reply only; the message then runs and is not lost
    yield* waitFor(() => Effect.map(store.messages(chat.id), (m) => m.some((x) => x.role === "assistant" && x.text === "ok")))
  })))

test("effort: a pinned chat's level reaches the session on every turn", () =>
  runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku", effort: "high", modelPinned: true })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "think" })
    yield* c.done
    expect(sessionLog.efforts.at(-1)).toBe("high")
  })))

test("effort: automatic, each agent answers with its own level; the chat's level is ignored", () =>
  runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const agent = yield* store.createAgent({ name: "Tester", instructions: "", model: "claude-cli/haiku", effort: "low" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "claude-cli/haiku", effort: "high" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "think" })
    yield* c.done
    expect(sessionLog.efforts.at(-1)).toBe("low")
  })))

// Model choice (chat.modelPinned): automatic = each agent answers with its own model; pinned = all with the chat's.
// The replies' models are read from the messages: the chat also runs its own side work on chat.model.
const repliesOf = (store: Repository, chatId: string) =>
  Effect.gen(function* () {
    return (yield* store.messages(chatId)).filter((m) => m.role === "assistant").map((m) => m.model)
  })
test("model: automatic, each agent answers with its own model; a pinned chat answers with its model for everyone", () => {
  const calls: string[] = []
  return runWith(":memory:", scripted({}, calls), Effect.gen(function* () {
    const store = yield* Store
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "a/m" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "", model: "b/m" })
    const auto = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "z/chat" })
    yield* sendAndWait(auto.id, "hi")
    yield* sendAndWait(auto.id, "@helper hi")
    expect(yield* repliesOf(store, auto.id)).toEqual(["a/m", "b/m"])

    const pinned = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "z/chat", modelPinned: true })
    yield* sendAndWait(pinned.id, "hi")
    yield* sendAndWait(pinned.id, "@helper hi")
    expect(yield* repliesOf(store, pinned.id)).toEqual(["z/chat", "z/chat"])
  }))
})

test("model: a model sent with a message pins the chat to it", () => {
  const calls: string[] = []
  return runWith(":memory:", scripted({}, calls), Effect.gen(function* () {
    const store = yield* Store
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "a/m" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "z/chat" })
    const runtime = yield* Runtime
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hi", model: "y/pick" })
    yield* c.done
    expect(calls).toEqual(["y/pick"])
    expect((yield* store.chat(chat.id))).toMatchObject({ model: "y/pick", modelPinned: true })
  }))
})

test("switching Claude → Codex → Claude: the Claude session survives and gets only what is new on return", () =>
  runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku" })
    const turnOnce = (text: string, model: string) =>
      Effect.gen(function* () {
        const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
        yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text, model })
        yield* c.done
      })
    const before = sessionLog.opened.length
    yield* turnOnce("alpha", "claude-cli/haiku")
    yield* turnOnce("bravo", "codex-cli/default")
    yield* turnOnce("charlie", "claude-cli/haiku")
    expect(sessionLog.opened.length - before).toBe(2) // Claude once, Codex once
    const back = sessionLog.prompts.at(-1)!
    expect(back).not.toContain("alpha") // Claude already has it
    expect(back).toContain("bravo") // what happened on Codex
    expect(back).toContain("charlie")
  })))

// ---------- failover (ARCHITECTURE §6.1) ----------

// Engine scripted per model: each call takes the next reply for that model ("ok" answers; anything else fails).
type Script = Record<string, Array<"ok" | { message: string; failure?: EngineEvent extends infer E ? (E extends { type: "error"; failure?: infer F } ? F : never) : never }>>
const scripted = (script: Script, calls: string[]) =>
  Layer.succeed(Engines, {
    run: (t) => {
      calls.push(t.model)
      const next = script[t.model]?.shift() ?? "ok"
      return next === "ok"
        ? Stream.make<EngineEvent[]>({ type: "text", delta: `from ${t.model}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        : Stream.make<EngineEvent[]>({ type: "text", delta: "half" }, { type: "error", ...next })
    }
  })

const sendAndWait = (chatId: string, text: string) =>
  Effect.gen(function* () {
    const runtime = yield* Runtime
    const c = yield* collect(chatId, (e) => e._tag === "turn-completed" || e._tag === "turn-failed")
    yield* runtime.send({ chatId, clientId: crypto.randomUUID(), text })
    yield* c.done
    return c.events
  })

test("failover: a provider error before acting moves the turn to the next route; the failed one is skipped for a while", () => {
  const calls: string[] = []
  return runWith(":memory:", scripted({ "a/m": [{ message: "529 overloaded", failure: { reason: "unavailable" } }] }, calls), Effect.gen(function* () {
    const store = yield* Store
    const agent = yield* store.createAgent({ name: "Dev", instructions: "", model: "a/m", failover: [{ model: "b/m", accountId: null }] })
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "a/m" })

    const events = yield* sendAndWait(chat.id, "hi")
    expect(calls).toEqual(["a/m", "b/m"])
    const sw = events.find((e) => e._tag === "failover")
    expect(sw?._tag === "failover" && [sw.switch.fromModel, sw.switch.toModel, sw.switch.reason]).toEqual(["a/m", "b/m", "unavailable"])
    const reply = (yield* store.messages(chat.id)).at(-1)!
    expect(reply).toMatchObject({ text: "from b/m", model: "b/m", error: null }) // the partial of the failed route is dropped
    expect(reply.switches.map((s) => s.reason)).toEqual(["unavailable"])

    // Within 10 minutes the failed route is skipped without trying it.
    yield* sendAndWait(chat.id, "again")
    expect(calls).toEqual(["a/m", "b/m", "b/m"])
  }))
})

test("failover: errors another model would repeat, or a turn without alternatives, don't switch", () => {
  const calls: string[] = []
  return runWith(":memory:", scripted({ "a/m": [{ message: "prompt too long" }, { message: "529", failure: { reason: "unavailable" } }] }, calls), Effect.gen(function* () {
    const store = yield* Store
    const agent = yield* store.createAgent({ name: "Dev", instructions: "", model: "a/m", failover: [{ model: "b/m", accountId: null }] })
    const withList = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "a/m" })
    yield* sendAndWait(withList.id, "hi")
    expect(calls).toEqual(["a/m"]) // content error: no switch
    expect((yield* store.messages(withList.id)).at(-1)).toMatchObject({ error: "prompt too long", switches: [] })

    const noList = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "a/m", modelPinned: true })
    yield* sendAndWait(noList.id, "hi")
    expect(calls).toEqual(["a/m", "a/m"]) // failover off: empty list
  }))
})

test("failover: a subscription limit holds the account until its reset, then the primary comes back by itself", () => {
  const calls: string[] = []
  const real = Date.now
  let now = Date.now() // a frozen clock: no real wall-clock window decides whether the limit is still on
  Date.now = () => now
  const until = now + 400
  return runWith(":memory:", scripted({ "claude-cli/sonnet": [{ message: "usage limit reached", failure: { reason: "limit", until } }] }, calls), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/sonnet", modelPinned: true })
    yield* store.setPreference("failover", JSON.stringify([{ model: "b/m", accountId: null }])) // the default list (Settings)

    yield* sendAndWait(chat.id, "one")
    expect(calls).toEqual(["claude-cli/sonnet", "b/m"])
    expect((yield* store.account("claude-default"))!.limitedUntil).toBe(until)

    const held = yield* sendAndWait(chat.id, "two") // still limited: straight to the alternative
    expect(calls).toEqual(["claude-cli/sonnet", "b/m", "b/m"])
    const sw = held.find((e) => e._tag === "failover")
    expect(sw?._tag === "failover" && [sw.switch.reason, sw.switch.until]).toEqual(["limit", until])

    now = until + 50
    yield* sendAndWait(chat.id, "three") // reset passed: back on the primary
    expect(calls.at(-1)).toBe("claude-cli/sonnet")
  })).finally(() => {
    Date.now = real
  })
})

test("failover (spec 011): a limit on a route without an account holds until its reset, across a restart; a past one is dropped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-aside-"))
  const db = join(dir, "zorel.db")
  const calls: string[] = []
  const until = Date.now() + 2 * 60 * 60_000 // two hours: well past the 10 minutes other failures get
  let chatId = ""
  await runWith(db, scripted({ "a/m": [{ message: "usage limit reached", failure: { reason: "limit", until } }] }, calls), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "a/m", modelPinned: true })
    chatId = chat.id
    yield* store.setPreference("failover", JSON.stringify([{ model: "b/m", accountId: null }]))
    yield* sendAndWait(chat.id, "one")
    expect(calls).toEqual(["a/m", "b/m"])
    expect(JSON.parse((yield* store.preference("setAsideRoutes"))!)).toEqual({ "provider:a": { until, reason: "limit" } })
  }))
  // A restart: the route is still set aside, so the turn goes straight to the alternative.
  await runWith(db, scripted({}, calls), Effect.gen(function* () {
    yield* sendAndWait(chatId, "two")
    expect(calls).toEqual(["a/m", "b/m", "b/m"])
    // Its reset now in the past: the next start drops it.
    yield* (yield* Store).setPreference("setAsideRoutes", JSON.stringify({ "provider:a": { until: Date.now() - 1, reason: "limit" } }))
  }))
  await runWith(db, scripted({}, calls), Effect.gen(function* () {
    yield* sendAndWait(chatId, "three")
    expect(calls.at(-1)).toBe("a/m")
  }))
  rmSync(dir, { recursive: true, force: true })
})

test("failover: the agent's own list first, else the default list in Settings, else none", () => {
  const calls: string[] = []
  const down = { message: "529", failure: { reason: "unavailable" as const } }
  return runWith(":memory:", scripted({ "a/m": [down, down] }, calls), Effect.gen(function* () {
    const store = yield* Store
    // No list anywhere: failover off.
    const plain = yield* plainAgent(store)
    const bare = yield* store.createChat({ projectId: null, agentIds: [plain.id], model: "a/m", modelPinned: true })
    yield* sendAndWait(bare.id, "hi")
    expect(calls).toEqual(["a/m"])

    // The default list: an agent with an empty list of its own falls back to it.
    yield* store.setPreference("failover", JSON.stringify([{ model: "g/m", accountId: null }]))
    expect(backupsOf(plain, parseFailover(yield* store.preference("failover")))).toEqual([{ model: "g/m", accountId: null }])
    yield* sendAndWait(bare.id, "again")
    expect(calls).toEqual(["a/m", "a/m", "g/m"])

    // The agent's own list wins over the default one (a/m is set aside by now, so the turn starts on the backup).
    const own = yield* store.createAgent({ name: "Own", instructions: "", model: "a/m", failover: [{ model: "o/m", accountId: null }] })
    expect(backupsOf(own, [{ model: "g/m", accountId: null }])).toEqual([{ model: "o/m", accountId: null }])
    const mine = yield* store.createChat({ projectId: null, agentIds: [own.id], model: "a/m" })
    yield* sendAndWait(mine.id, "hi")
    expect(calls.at(-1)).toBe("o/m")
  }))
})

// An extra Claude account and the default one as its backup. The `claude` on the PATH is a stand-in: `status` is what its
// `auth status` prints, and signing in works.
const twoClaudes = async (status: string, script: Script, use: (o: { calls: string[]; chatId: string }) => Effect.Effect<void, unknown, Runtime | Store | Accounts>) => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-two-claudes-"))
  writeFileSync(join(dir, "claude"), `#!/bin/sh\ncase "$*" in\n"auth status --json") if [ -f "${dir}/in" ]; then echo '{"loggedIn":true}'; else echo '${status}'; fi ;;\n"auth login --claudeai") touch "${dir}/in" ;;\nesac\n`)
  chmodSync(join(dir, "claude"), 0o755)
  const path = process.env.PATH
  process.env.PATH = [dir, path].join(delimiter)
  const calls: string[] = []
  try {
    await runWith(":memory:", scripted(script, calls), Effect.gen(function* () {
      const store = yield* Store
      yield* store.ensureAccount({ id: "extra", label: "Extra", kind: "subscription", provider: "claude", home: join(dir, "extra"), secret: null, baseUrl: null, identity: null })
      yield* store.setPreference("failover", JSON.stringify([{ model: "claude-cli/opus", accountId: "claude-default" }]))
      const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/opus", modelPinned: true, accountId: "extra" })
      yield* use({ calls, chatId: chat.id })
    }) as Effect.Effect<void, unknown, Runtime | Store>)
  } finally {
    process.env.PATH = path
    rmSync(dir, { recursive: true, force: true })
  }
}
const NOT_SIGNED_IN = { message: "Not logged in · Please run /login", failure: { reason: "auth" as const } }
const lastReply = (chatId: string) => Effect.flatMap(Store, (store) => Effect.map(store.messages(chatId), (all) => all.at(-1)!))

test.skipIf(process.platform === "win32")("failover: a sign-in refused once, with the account signed in or its check unanswered, is tried again on the same account", async () => {
  for (const status of ['{"loggedIn":true}', "keychain timed out"])
    await twoClaudes(status, { "claude-cli/opus": [NOT_SIGNED_IN] }, ({ calls, chatId }) =>
      Effect.gen(function* () {
        yield* sendAndWait(chatId, "hi")
        expect(calls).toHaveLength(2)
        expect(yield* lastReply(chatId)).toMatchObject({ accountId: "extra", text: "from claude-cli/opus", error: null, switches: [] })
      })
    )
})

test.skipIf(process.platform === "win32")("failover: a real sign-out moves on at once and is skipped, until the person signs in again", () =>
  twoClaudes('{"loggedIn":false}', { "claude-cli/opus": [NOT_SIGNED_IN] }, ({ calls, chatId }) =>
    Effect.gen(function* () {
      yield* sendAndWait(chatId, "one")
      expect(calls).toHaveLength(2) // the refused one and the backup: no second try
      expect(yield* lastReply(chatId)).toMatchObject({ accountId: "claude-default", switches: [{ fromAccountId: "extra", reason: "auth", until: null }] })
      yield* sendAndWait(chatId, "two")
      expect(calls).toHaveLength(3)
      expect(yield* lastReply(chatId)).toMatchObject({ accountId: "claude-default", switches: [{ reason: "auth" }] })

      const accounts = yield* Accounts
      yield* accounts.login("extra")
      for (let i = 0; !accounts.signedInAt("extra") && i < 200; i++) yield* Effect.sleep("25 millis")
      yield* sendAndWait(chatId, "three")
      expect(yield* lastReply(chatId)).toMatchObject({ accountId: "extra", switches: [] })
    })
  )
)

test.skipIf(process.platform === "win32")("failover: a sign-in the provider keeps refusing falls back after the second try", () =>
  twoClaudes('{"loggedIn":true}', { "claude-cli/opus": [NOT_SIGNED_IN, NOT_SIGNED_IN] }, ({ calls, chatId }) =>
    Effect.gen(function* () {
      yield* sendAndWait(chatId, "hi")
      expect(calls).toHaveLength(3)
      expect(yield* lastReply(chatId)).toMatchObject({ accountId: "claude-default", switches: [{ fromAccountId: "extra", reason: "auth" }] })
    })
  )
)

test("failover: \"not connected\" from before a restart (an update) isn't repeated without trying the account", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-aside-auth-"))
  const db = join(dir, "zorel.db")
  const calls: string[] = []
  await runWith(db, scripted({}, calls), Effect.flatMap(Store, (store) => store.setPreference("setAsideRoutes", JSON.stringify({ "account:claude-default": { until: Date.now() + 9 * 60_000, reason: "auth" } }))))
  await runWith(db, scripted({}, calls), Effect.gen(function* () {
    const store = yield* Store
    yield* store.setPreference("failover", JSON.stringify([{ model: "b/m", accountId: null }]))
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/opus", modelPinned: true })
    yield* sendAndWait(chat.id, "hi")
    expect(calls).toEqual(["claude-cli/opus"])
    expect(yield* lastReply(chat.id)).toMatchObject({ switches: [] })
  }))
  rmSync(dir, { recursive: true, force: true })
})

test("failover: the default list as stored: unreadable or malformed reads as none", () => {
  expect(parseFailover(undefined)).toEqual([])
  expect(parseFailover("not json")).toEqual([])
  expect(parseFailover(JSON.stringify([{ model: "b/m", accountId: "acc" }, { model: 3 }]))).toEqual([{ model: "b/m", accountId: "acc" }])
})

test("failover: when every route fails, the turn fails once and lists each attempt", () => {
  const calls: string[] = []
  const down = { message: "fetch failed", failure: { reason: "network" as const } }
  return runWith(":memory:", scripted({ "a/m": [down], "b/m": [down, down, down] }, calls), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "a/m", modelPinned: true })
    yield* store.setPreference("failover", JSON.stringify([{ model: "b/m", accountId: null }]))
    const events = yield* sendAndWait(chat.id, "hi")
    // a/m fails and the turn moves on at once; b/m is the last route, so a passing failure is tried again (twice) before giving up.
    expect(calls).toEqual(["a/m", "b/m", "b/m", "b/m"])
    expect(events.filter((e) => e._tag === "turn-failed")).toHaveLength(1)
    const error = (yield* store.messages(chat.id)).at(-1)!.error!
    expect(error).toContain("a/m: network")
    expect(error).toContain("b/m: network")
  }))
})

test("retry: a passing failure on the only route is tried again and the reply comes through; a sign-in problem is not", async () => {
  const calls: string[] = []
  const flaky = { message: "fetch failed", failure: { reason: "network" as const } }
  await runWith(":memory:", scripted({ "a/m": [flaky] }, calls), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "a/m", modelPinned: true })
    yield* sendAndWait(chat.id, "hi")
    expect(calls).toEqual(["a/m", "a/m"])
    expect((yield* store.messages(chat.id)).at(-1)).toMatchObject({ text: "from a/m", error: null }) // the half reply of the first try is gone
  }))
  const other: string[] = []
  await runWith(":memory:", scripted({ "a/m": [{ message: "not signed in", failure: { reason: "auth" as const } }] }, other), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "a/m", modelPinned: true })
    yield* sendAndWait(chat.id, "hi")
    expect(other).toEqual(["a/m"])
  }))
})

// Spec 046: a native-session engine whose turns follow a script (one entry per turn call); "ok" finishes the reply.
type Drop = { readonly reason: "network" | "timeout" | "limit" | "auth"; readonly edit?: boolean; readonly text?: string }
const continuing = (script: Array<Drop | "ok">, prompts: string[], hasSession = true) =>
  Layer.succeed(Engines, {
    run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
    hasSession: () => hasSession,
    open: () => Effect.succeed({
      alive: () => true,
      close: Effect.void,
      turn: (input) => {
        prompts.push(input.prompt)
        const next = script.shift() ?? "ok"
        if (next === "ok") return Stream.make<EngineEvent[]>({ type: "text", delta: " rest" }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        const step: EngineEvent[] = next.edit ? [{ type: "step", step: { id: "e1", kind: "edit", title: "Edit a.txt", detail: "", files: ["a.txt"], status: "ok", output: "done" } }] : []
        return Stream.make<EngineEvent[]>({ type: "text", delta: next.text ?? "half" }, ...step, { type: "error", message: "stream disconnected", failure: { reason: next.reason } })
      }
    })
  })

test("continuation (spec 046): a drop after text is finished by the same session, text kept, once", async () => {
  const prompts: string[] = []
  await runWith(":memory:", continuing([{ reason: "network" }], prompts), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku", modelPinned: true })
    const events = yield* sendAndWait(chat.id, "hi")
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain("cut off")
    expect(prompts[1]).not.toContain("hi")
    expect(events.filter((e) => e._tag === "continuing")).toHaveLength(1)
    expect((yield* store.messages(chat.id)).at(-1)).toMatchObject({ text: "half rest", error: null })
  }))
})

test("continuation: a drop after an edit continues once, and a second drop fails with the error", async () => {
  const prompts: string[] = []
  await runWith(":memory:", continuing([{ reason: "timeout", edit: true }, "ok"], prompts), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku", modelPinned: true })
    yield* sendAndWait(chat.id, "hi")
    expect(prompts).toHaveLength(2)
    const reply = (yield* store.messages(chat.id)).at(-1)!
    expect(reply).toMatchObject({ text: "half rest", error: null })
    expect(reply.steps.some((x) => x.tool === "edit")).toBe(true)
  }))
  const twice: string[] = []
  await runWith(":memory:", continuing([{ reason: "network", edit: true }, { reason: "network", text: " more" }, "ok"], twice), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku", modelPinned: true })
    const events = yield* sendAndWait(chat.id, "hi")
    expect(twice).toHaveLength(2) // one continuation, no more
    expect(events.some((e) => e._tag === "turn-failed")).toBe(true)
    expect((yield* store.messages(chat.id)).at(-1)).toMatchObject({ text: "half more", error: "stream disconnected" })
  }))
})

test("continuation: a limit or a sign-in problem never continues; nor does a sessionless engine; a user Stop does not either", async () => {
  for (const reason of ["limit", "auth"] as const) {
    const prompts: string[] = []
    await runWith(":memory:", continuing([{ reason, edit: true }], prompts), Effect.gen(function* () {
      const store = yield* Store
      const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku", modelPinned: true })
      yield* sendAndWait(chat.id, "hi")
      expect(prompts).toHaveLength(1)
    }))
  }
  const calls: string[] = []
  const down = { message: "fetch failed", failure: { reason: "network" as const } }
  await runWith(":memory:", scripted({ "a/m": [down, down, down] }, calls), Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "a/m", modelPinned: true })
    const events = yield* sendAndWait(chat.id, "hi")
    expect(calls).toEqual(["a/m", "a/m", "a/m"]) // today's retries, no continuation
    expect(events.some((e) => e._tag === "continuing")).toBe(false)
  }))
  // The stall guard sets reason "unavailable" and the user's Stop interrupts the turn: neither reaches worthContinuing.
  expect(worthContinuing("unavailable")).toBe(false)
  await runWith(":memory:", Sessions, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/haiku" })
    const c = yield* collect(chat.id, (e) => e._tag === "interrupted")
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "slow" })
    while (!c.events.some((e) => e._tag === "text")) yield* Effect.sleep("10 millis")
    yield* runtime.interrupt(chat.id)
    yield* c.done
    expect(c.events.some((e) => e._tag === "continuing")).toBe(false)
  }))
})

test("retry: which failures are worth it, and the wait doubles with a little jitter", () => {
  expect(["network", "timeout", "rate_limit"].every((r) => worthRetrying(r as never))).toBe(true)
  expect(["limit", "billing", "auth", "unavailable"].some((r) => worthRetrying(r as never))).toBe(false)
  const keep = RETRY.baseMs
  RETRY.baseMs = 1000
  expect([retryDelayMs(0, 0), retryDelayMs(1, 0), retryDelayMs(2, 0)]).toEqual([1000, 2000, 4000])
  expect(retryDelayMs(0, 1)).toBe(1500)
  RETRY.baseMs = keep
})

// ---------- workspace (ARCHITECTURE §9.1) ----------

test("workspace: the agent works in the project folder; the turn records what it changed; the next turn knows", () => {
  const folder = mkdtempSync(join(tmpdir(), "zorel-proj-"))
  writeFileSync(join(folder, "a.ts"), "export const a = 1\n")
  const prompts: string[] = []
  const editing = Layer.succeed(Engines, {
    run: (t) => {
      prompts.push(t.messages.map((m) => m.text).join("\n"))
      if (t.messages.length === 1) writeFileSync(join(t.cwd, "a.ts"), "export const a = 2\n")
      return Stream.make<EngineEvent[]>(
        { type: "step", step: { id: "s1", kind: "edit", title: "Edit a.ts", detail: "a.ts", files: ["a.ts"], status: "running", output: "" } },
        { type: "step", step: { id: "s1", kind: "edit", title: "Edit a.ts", detail: "a.ts", files: ["a.ts"], status: "ok", output: "" } },
        { type: "text", delta: `cwd=${t.cwd}` },
        { type: "done", usage: { inputTokens: 1, outputTokens: 1 } }
      )
    }
  })
  return runWith(":memory:", editing, Effect.gen(function* () {
    const store = yield* Store
    const project = yield* store.createProject({ name: "app", brief: "", path: folder })
    const chat = yield* store.createChat({ projectId: project.id, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const events = yield* sendAndWait(chat.id, "change a")
    expect(events.some((e) => e._tag === "step-finished" && e.step.kind === "edit" && e.step.status === "ok")).toBe(true)
    const reply = (yield* store.messages(chat.id)).at(-1)!
    expect(reply.text).toBe(`cwd=${folder}`)
    expect(reply.changes).toEqual([{ path: "a.ts", added: 1, removed: 1, status: "modified" }])
    // The saved step keeps the live list's summary and detail (the transcript keeps `args`), so a finished reply shows the same lines.
    expect(reply.steps).toHaveLength(2)
    expect(reply.steps[0]).toMatchObject({ tool: "edit", args: "a.ts", status: "ok", result: "", title: "Edit a.ts", detail: "a.ts" })
    expect(reply.steps[1]).toMatchObject({ tool: "reply", title: "Replied" }) // the reply's own time closes the list
    const turn = (yield* store.turnRow(reply.turnId!))!
    expect(turn.treeBefore && turn.treeAfter && turn.treeBefore !== turn.treeAfter).toBe(true)

    yield* sendAndWait(chat.id, "and now?")
    expect(prompts[1]).toContain("[Done in this turn: edited a.ts (+1 −1)]")
    rmSync(folder, { recursive: true, force: true })
  }))
})

test("timing steps: Thought before the tools, Replied after, both for the reader only (not the transcript)", () => {
  const prompts: string[] = []
  const thinking = Layer.succeed(Engines, {
    run: (t) => {
      prompts.push(t.messages.map((m) => m.text).join("\n"))
      return Stream.make<EngineEvent[]>(
        { type: "thinking" },
        { type: "step", step: { id: "r1", kind: "run", title: "Check git status", detail: "git status", files: [], status: "running", output: "" } },
        { type: "step", step: { id: "r1", kind: "run", title: "Check git status", detail: "git status", files: [], status: "ok", output: "clean" } },
        { type: "text", delta: "all clean" },
        { type: "done", usage: { inputTokens: 1, outputTokens: 1 } }
      )
    }
  })
  return runWith(":memory:", thinking, Effect.gen(function* () {
    const store = yield* Store
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/opus", modelPinned: true })
    yield* sendAndWait(chat.id, "status?")
    const reply = (yield* store.messages(chat.id)).at(-1)!
    expect(reply.steps.map((s) => s.tool)).toEqual(["thought", "run", "reply"])
    expect(reply.steps[0]).toMatchObject({ title: "Thought", detail: "Claude Code · Opus", status: "ok" })
    expect(typeof reply.steps[0]!.ms).toBe("number")
    expect(reply.steps[1]).toMatchObject({ args: "git status", title: "Check git status", detail: "git status" })
    expect(reply.steps[2]).toMatchObject({ title: "Replied", detail: "Claude Code · Opus" })
    yield* sendAndWait(chat.id, "again")
    // The next prompt remembers the command, not the two timing steps.
    expect(prompts[1]).toContain("ran `git status` (ok)")
    expect(prompts[1]).not.toContain("Thought")
    expect(prompts[1]).not.toContain("Replied")
  }))
})

test("timing steps: no Thought when the engine showed no reasoning; no Replied without an answer", () => {
  const t = replyTiming()
  expect(t.steps([], "Codex", 10)).toEqual([])
  t.text(100)
  t.text(1600)
  expect(t.steps([], "Codex", 2000)).toEqual([{ tool: "reply", args: "", status: "ok", result: "", title: "Replied", detail: "Codex", ms: 1500 }])
  // Reasoning runs from its first sign to the next text or step; two spans add up.
  const u = replyTiming()
  u.thinking(0)
  u.thinking(400)
  u.step(1000)
  u.thinking(5000)
  u.text(5300)
  const steps = u.steps([], "Codex", 5400)
  expect(steps.map((s) => s.tool)).toEqual(["thought", "reply"])
  expect(steps[0]!.ms).toBe(1300)
  // Writing is timed on its own: text, a 5 s tool, text again adds up the writing, not the tool.
  const w = replyTiming()
  w.text(0)
  w.text(1000)
  w.step(1100) // the tool starts
  w.text(6100) // it ended; the agent writes again
  w.text(7100)
  expect(w.steps([], "Codex", 7200).find((s) => s.tool === "reply")!.ms).toBe(2000)
  // A failover starts the reply over.
  u.reset()
  expect(u.steps([], "Codex", 9000)).toEqual([])
})

type GStep = { kind: string; title: string; detail?: string | undefined; status: string; output: string }
const gs = (title: string, status = "ok", output = "", kind = "run", detail?: string): GStep => ({ kind, title, detail, status, output })
const editOk = gs("Edit a.ts", "ok", "The file a.ts has been updated successfully.", "edit", "a.ts")
const feed = (steps: readonly GStep[]) => {
  const g = runawayGuard()
  return steps.map((s) => g(s))
}

// Each signal stops at its threshold (the last result) and not one step earlier; the negative case looks alike but does not repeat.
test.each([
  { name: "same call 3x, whatever the output", steps: [gs("ls", "ok", "a"), gs("ls", "ok", "b"), gs("ls", "ok", "c")], stops: "same call" },
  { name: "same call 3x, a re-read with no edit between", steps: [0, 1, 2].map(() => gs("Read a.ts", "ok", "x", "read", "a.ts")), stops: "same call" },
  { name: "same error 3x from different calls", steps: [gs("a", "error", "ENOENT: no such file /tmp/x1/a.ts"), gs("b", "refused", "ENOENT: no such file /tmp/x22/b.ts"), gs("c", "error", "ENOENT: no such file /tmp/x3/c.ts")], stops: "same error" },
  { name: "4 failures in a row", steps: [0, 1, 2, 3].map((i) => gs(`t${i}`, "error", `boom ${"abcdefghij"[i]!.repeat(3)}`)), stops: "4 steps" },
  { name: "A-B-A-B", steps: [gs("A"), gs("B"), gs("A"), gs("B")], stops: "A-B-A-B" },
])("runaway guard: $name stops, one step earlier does not", ({ steps, stops }) => {
  const out = feed(steps)
  expect(out.slice(0, -1).every((r) => r === undefined)).toBe(true)
  expect(out.at(-1)).toContain(stops)
})

test.each([
  { name: "same call twice", steps: [gs("ls", "ok", "a"), gs("ls", "ok", "b")] },
  { name: "same command with another detail", steps: [gs("Run", "ok", "x", "run", "git a"), gs("Run", "ok", "x", "run", "git b"), gs("Run", "ok", "x", "run", "git c")] },
  { name: "different errors", steps: [gs("a", "error", "no such file"), gs("b", "error", "permission denied"), gs("c", "error", "timed out")] },
  { name: "same error with a success between", steps: [gs("a", "error", "boom"), gs("b", "ok"), gs("c", "error", "boom"), gs("d", "ok"), gs("e", "error", "boom")] },
  { name: "3 failures", steps: [gs("a", "error", "x1"), gs("b", "error", "y2"), gs("c", "error", "z3")] },
  { name: "A-B-A-C", steps: [gs("A"), gs("B"), gs("A"), gs("C")] },
  { name: "A-A-B-B", steps: [gs("A"), gs("A"), gs("B"), gs("B")] },
  { name: "A-B-A-B cut by an edit", steps: [gs("A"), gs("B"), gs("A"), editOk, gs("B")] },
  { name: "same call 3x cut by an edit", steps: [gs("ls"), gs("ls"), editOk, gs("ls"), gs("ls")] },
  { name: "failures cut by a success", steps: [gs("a", "error", "x1"), gs("b", "error", "y2"), gs("c", "error", "z3"), gs("d"), gs("e", "error", "w4")] },
  { name: "many successful edits", steps: Array.from({ length: 12 }, () => editOk) },
])("runaway guard: $name does not stop", ({ steps }) => {
  expect(feed(steps).every((r) => r === undefined)).toBe(true)
})

test("runaway guard: a failed or refused edit repeated is not progress", () => {
  const edit = (status: string) => gs("Edit a.ts", status, "old_string not found", "edit", "a.ts")
  expect(feed([edit("error"), edit("error"), edit("error")]).at(-1)).toContain("3 times")
  expect(feed([edit("refused"), edit("refused"), edit("refused")]).at(-1)).toContain("3 times")
})

// zorel_start_task: the teammate works in its own chat and its answer comes back to the asking chat, where the
// asking agent takes the next turn.
const Delegating = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const last = t.messages.at(-1)!.text
        let text = "thanks, got it"
        if (last.startsWith("Task from")) {
          await new Promise((r) => setTimeout(r, 100)) // long enough for the asking chat to show it waits
          text = "Status: done. The answer is 42"
        } else if (last === "delegate") {
          const r = await t.tools!.call("zorel_start_task", { agent: "@helper", task: "work out the answer" })
          text = r.isError ? `refused: ${JSON.stringify(r.content)}` : "started"
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("start_task: the teammate's answer comes back to the asking chat and the asker continues", () =>
  runWith(":memory:", Delegating, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y", access: "workspace" }) // the teammate is in the channel
    const seen: ChatStatus[] = []
    yield* Effect.forkDetach(Stream.runForEach(runtime.subscribeStatus, (s) => Effect.sync(() => s.chatId === chat.id && seen.push(s))))
    yield* Effect.sleep("10 millis")
    yield* runtime.send({ chatId: chat.id, clientId: "task-1", text: "delegate" })
    let msgs = yield* store.messages(chat.id)
    for (let i = 0; i < 300 && msgs.length < 4; i++) {
      yield* Effect.sleep("10 millis")
      msgs = yield* store.messages(chat.id)
    }
    expect(msgs.map((m) => m.text.split("\n")[0])).toEqual(["delegate", "started", "Status: done. The answer is 42", "thanks, got it"])
    expect(msgs[2]!.text).toContain("[Open the task](#/chat/")
    expect(yield* store.openTasks()).toEqual([]) // reported once
    // While the task ran, the chat said the lead waits for the helper; once it reported back, nobody waits.
    expect(seen.some((s) => s.waits?.[0]?.agentId === lead.id && s.waits[0].on[0] === helper.id && s.waits[0].taskChatId !== null)).toBe(true)
    expect(seen.at(-1)?.waits).toEqual([])
    expect((yield* store.chats()).find((c) => c.id !== chat.id)?.access).toBeNull() // no chat level to carry: the teammate works at its own
    expect((yield* store.chats()).find((c) => c.id !== chat.id)?.parentId).toBe(chat.id) // still under the asking chat after it reported back
    const runs = yield* store.agentRuns(lead.id, (yield* store.chats()).map((c) => c.id)) // its sessions' runs, newest first: the wrap-up, then the delegation
    expect(runs.map((r) => [r.chatId, r.state, r.preview])).toEqual([[chat.id, "completed", "thanks, got it"], [chat.id, "completed", "started"]])
  })))

// Spec 053: a review. The reviewer's report ends in a verdict the server reads; the asker is told that reading, not the reviewer's word.
const Reviewing = (verdicts: string[]) => {
  const asked: string[] = []
  const handled = new Set<string>()
  return {
    asked,
    layer: Layer.succeed(Engines, {
      run: (t) =>
        Stream.unwrap(
          Effect.promise(async () => {
            const last = [...t.messages].reverse().find((m) => m.role === "user" && !m.text.startsWith("["))!.text
            let text = "ok"
            if (last.startsWith("Task from")) text = verdicts.shift() ?? "Verdict: approved"
            else if (last.startsWith("review") && !handled.has(last)) {
              handled.add(last) // the asker's next turn (after the verdict) sees the same message: it asks once per message
              const r = await t.tools!.call("zorel_request_review", { agent: last.includes("self") ? "@dev" : "@critic", subject: last.includes("other") ? "other code" : "the code" })
              asked.push(r.isError ? `refused: ${JSON.stringify(r.content)}` : "asked")
              text = asked.at(-1)!
            }
            return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
          })
        )
    })
  }
}
const waitMessages = (chatId: string, n: number) =>
  Effect.gen(function* () {
    const store = yield* Store
    let msgs = yield* store.messages(chatId)
    for (let i = 0; i < 300 && msgs.length < n; i++) {
      yield* Effect.sleep("10 millis")
      msgs = yield* store.messages(chatId)
    }
    return msgs
  })

test("review: the server reads the verdict, records it, finishes the review, and tells the asker", () => {
  const r = Reviewing(["Verdict: changes_requested\nFindings: off by one"])
  return runWith(":memory:", r.layer, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const dev = yield* store.createAgent({ name: "Dev", instructions: "", model: "x/y" })
    const critic = yield* store.createAgent({ name: "Critic", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [dev.id, critic.id], model: "x/y", access: "workspace" })
    yield* runtime.send({ chatId: chat.id, clientId: "rv-1", text: "review" })
    const msgs = yield* waitMessages(chat.id, 4)
    expect(msgs[2]!.text).toContain("Review verdict (read by the server): changes_requested. Round 1 of 3.")
    expect(msgs[2]!.text).toContain("ask again with zorel_request_review")
    const [task] = yield* store.reviewsAsked(chat.id, dev.id)
    expect([task!.kind, task!.verdict, task!.round, task!.closed, task!.subjectHash === null]).toEqual(["review", "changes_requested", 1, "done", false])
    expect(task!.title.startsWith("Review:")).toBe(true)
  }))
})

test("review: no readable verdict is not approved and stays open for the person", () => {
  const r = Reviewing(["Looks good to me, ship it."])
  return runWith(":memory:", r.layer, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const dev = yield* store.createAgent({ name: "Dev", instructions: "", model: "x/y" })
    const critic = yield* store.createAgent({ name: "Critic", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [dev.id, critic.id], model: "x/y", access: "workspace" })
    yield* runtime.send({ chatId: chat.id, clientId: "rv-2", text: "review" })
    const msgs = yield* waitMessages(chat.id, 4)
    expect(msgs[2]!.text).toContain("none: the reviewer gave no readable verdict, so this is not approved")
    const [task] = yield* store.reviewsAsked(chat.id, dev.id)
    expect([task!.verdict, task!.closed, task!.outcome]).toEqual([null, null, "blocked"])
  }))
})

test("review: after 3 rounds without approval it stops asking and sends the agent to the person; an approval starts over", () => {
  const r = Reviewing(["Verdict: changes_requested", "Verdict: changes_requested", "Verdict: changes_requested", "Verdict: approved"])
  return runWith(":memory:", r.layer, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const dev = yield* store.createAgent({ name: "Dev", instructions: "", model: "x/y" })
    const critic = yield* store.createAgent({ name: "Critic", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [dev.id, critic.id], model: "x/y", access: "workspace" })
    let n = 0
    for (const text of ["review a", "review b", "review c", "review d"]) {
      yield* runtime.send({ chatId: chat.id, clientId: text, text })
      n += text === "review d" ? 2 : 4 // the fourth is refused: no verdict comes back
      yield* waitMessages(chat.id, n)
    }
    expect(r.asked.slice(0, 3)).toEqual(["asked", "asked", "asked"])
    expect(r.asked[3]).toContain("3 times without approving")
    expect((yield* store.reviewsAsked(chat.id, dev.id)).map((t) => t.round).reverse()).toEqual([1, 2, 3])
  }))
})

test("review: not yourself, and not someone outside the chat", () => {
  const r = Reviewing(["Verdict: approved"])
  return runWith(":memory:", r.layer, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const dev = yield* store.createAgent({ name: "Dev", instructions: "", model: "x/y" })
    const critic = yield* store.createAgent({ name: "Critic", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [dev.id], model: "x/y", access: "workspace" }) // the critic is not in it
    yield* runtime.send({ chatId: chat.id, clientId: "rv-3", text: "review self" })
    yield* waitMessages(chat.id, 2)
    yield* runtime.send({ chatId: chat.id, clientId: "rv-4", text: "review" })
    yield* waitMessages(chat.id, 4)
    expect(r.asked[0]).toContain("can't review your own work")
    expect(r.asked[1]).toContain("No agent")
  }))
})

// Spec 027: a hand-off is a task. Its report's "Status:" line sets the outcome; "done" closes it, "blocked" keeps it open.
const Reporting = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        // The person's latest message: a task's report-back turn may answer after it, so it isn't always the last.
        const last = [...t.messages].reverse().find((m) => m.role === "user" && !m.text.startsWith("["))!.text
        let text = "thanks, got it"
        if (last.startsWith("Task from")) {
          await new Promise((r) => setTimeout(r, 50))
          text = last.includes("blocked please") ? "Status: blocked\nResult: waiting on the API key" : "Status: done\nResult: the answer is 42"
        } else if (last.startsWith("delegate")) {
          const r = await t.tools!.call("zorel_start_task", { agent: "@helper", task: last.includes("blocked") ? "blocked please" : "work out the answer" })
          text = r.isError ? `refused: ${JSON.stringify(r.content)}` : "started"
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("start_task keeps a task: 'Status: done' leaves it open for the person (Sua vez), 'Status: blocked' keeps the outcome", () =>
  runWith(":memory:", Reporting, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y", access: "workspace" }) // the teammate is in the channel
    yield* runtime.send({ chatId: chat.id, clientId: "task-done", text: "delegate" })
    yield* waitFor(() => Effect.map(store.tasks({ open: true, limit: 50 }), (ts) => ts.some((t) => t.outcome === "done")))
    const [done] = (yield* store.tasks({ open: true, limit: 50 })).filter((t) => t.outcome === "done")
    expect(done).toMatchObject({ chatId: chat.id, agentId: helper.id, byAgentId: lead.id, title: "work out the answer", closed: null, outcome: "done" })
    expect(done!.taskChatId).not.toBeNull()

    yield* runtime.send({ chatId: chat.id, clientId: "task-blocked", text: "delegate blocked" })
    yield* waitFor(() => Effect.map(store.tasks({ open: true, limit: 50 }), (ts) => ts.some((t) => t.title === "blocked please" && t.outcome === "blocked")))
    const [blocked] = (yield* store.tasks({ open: true, limit: 50 })).filter((t) => t.title === "blocked please")
    expect(blocked).toMatchObject({ closed: null, outcome: "blocked" })
    expect(yield* store.tasks({ open: false, limit: 50 })).toEqual([])
  })))

// Spec 027, zorel_task: an agent keeps its plan on its chat's board: it creates, retitles and closes tasks of this chat,
// and is refused for a task of another chat.
let foreignTask = ""
const Planning = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        let text = "noted"
        if (t.messages.at(-1)!.text === "plan") {
          const made = await t.tools!.call("zorel_task", { action: "create", title: "Write the spec" })
          const id = JSON.parse((made.content[0] as { text: string }).text).id as string
          const up = await t.tools!.call("zorel_task", { action: "update", task: id, title: "Write the spec for 027" })
          const close = await t.tools!.call("zorel_task", { action: "close", task: id })
          const other = await t.tools!.call("zorel_task", { action: "close", task: foreignTask })
          text = `${up.isError ? "failed" : "retitled"} ${close.isError ? "failed" : "closed"} ${other.isError ? "refused" : "closed"}`
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("zorel_task: the agent keeps its plan in its own chat, and is refused for another chat's task", () =>
  runWith(":memory:", Planning, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y", access: "workspace" })
    const elsewhere = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y", access: "workspace" })
    foreignTask = (yield* store.createTask({ chatId: elsewhere.id, taskChatId: null, agentId: lead.id, byAgentId: null, title: "Not here" })).id
    yield* runtime.send({ chatId: chat.id, clientId: "plan-1", text: "plan" })
    yield* waitFor(() => Effect.map(store.messages(chat.id), (ms) => ms.some((m) => m.text === "retitled closed refused")))
    const [mine] = yield* store.tasks({ open: false, chatId: chat.id, limit: 50 })
    expect(mine).toMatchObject({ chatId: chat.id, taskChatId: null, agentId: lead.id, byAgentId: lead.id, title: "Write the spec for 027", closed: "done" })
    expect(yield* store.task(foreignTask)).toMatchObject({ closed: null, title: "Not here" })
  })))

// Spec 027: a hand-off's task closes by its report, so the agent's own close is refused while it stays open.
let handOffTask = ""
const HandOffClose = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        let text = "noted"
        if (t.messages.at(-1)!.text === "close hand-off") {
          const close = await t.tools!.call("zorel_task", { action: "close", task: handOffTask })
          text = close.isError ? "refused" : "closed"
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("zorel_task: a hand-off's task is not closed by the agent's close (its report closes it)", () =>
  runWith(":memory:", HandOffClose, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y", access: "workspace" })
    const hand = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y", access: "workspace" })
    handOffTask = (yield* store.createTask({ chatId: chat.id, taskChatId: hand.id, agentId: lead.id, byAgentId: null, title: "Hand-off" })).id
    yield* runtime.send({ chatId: chat.id, clientId: "hand-off-close-1", text: "close hand-off" })
    yield* waitFor(() => Effect.map(store.messages(chat.id), (ms) => ms.some((m) => m.text === "refused")))
    expect(yield* store.task(handOffTask)).toMatchObject({ taskChatId: hand.id, closed: null })
  })))

// zorel_ask_user: the agent waits on a question card; the person's answer comes back as the tool's result.
const Asking = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const r = await t.tools!.call(ASK_TOOL.name, { question: "Which port?", options: ["3000", "8080"] })
        const text = r.content.map((c) => ("text" in c ? c.text : "")).join("")
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("ask_user: the question waits as a card and the answer comes back to the agent", () =>
  runWith(":memory:", Asking, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: "ask-1", text: "start the server" })
    while (!c.events.some((e) => e._tag === "approval")) yield* Effect.sleep("10 millis")
    const card = c.events.find((e) => e._tag === "approval")!
    expect(card._tag === "approval" && [card.approval.kind, card.approval.summary, card.approval.args]).toEqual(["question", "Which port?", '{"options":["3000","8080"]}'])
    // Plain words for the Pendências: a question's title, and the question as the preview.
    expect(card._tag === "approval" && [card.approval.title, card.approval.preview]).toEqual([{ key: "approval.titles.question" }, "Which port?"])
    if (card._tag === "approval") yield* runtime.decide(card.approval.id, "approved", "8080")
    yield* c.done
    const msgs = yield* store.messages(chat.id)
    expect(msgs.at(-1)!.text).toBe("The user answered: 8080")
    // The question and its answer stay on the reply, so the chat shows them after a reload.
    expect(msgs.at(-1)!.steps.filter((s) => s.tool === ASK_TOOL.name).map((s) => [s.title, s.status, s.result])).toEqual([["Which port?", "ok", "8080"]])
    // The live step says the same as the kept one.
    expect(c.events.flatMap((e) => (e._tag === "step-finished" && e.step.tool === ASK_TOOL.name && e.step.status !== "waiting" ? [[e.step.status, e.step.output]] : []))).toEqual([["ok", "8080"]])
  })))

// The engine calls the tool from outside the server's context: the way to the person's browsers must still be there.
test("ask_user: the question reaches the person's browser, with its chat and how much waits", async () => {
  const sent: unknown[] = []
  const push = (to: { endpoint: string }, text: string) => Effect.sync(() => (sent.push([to.endpoint, JSON.parse(text)]), "sent" as const))
  const path = join(mkdtempSync(join(tmpdir(), "zorel-rt-push-")), "z.db")
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y", ownerId: "ana" })
    const db = new Database(path)
    db.query("INSERT INTO devices (id, person_id, name, kind, public_key, state, created_at, used_at, push_token) VALUES ('b', 'ana', 'b', 'browser', '', 'active', ?, ?, ?)").run(Date.now(), Date.now(), '{"endpoint":"https://web.push.apple.com/a"}')
    db.close()
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: "ask-push", text: "start the server" })
    while (!sent.length) yield* Effect.sleep("10 millis")
    expect(sent).toEqual([["https://web.push.apple.com/a", { reason: "needs-you", chatId: chat.id, waiting: 1 }]])
    const card = c.events.find((e) => e._tag === "approval")!
    if (card._tag === "approval") yield* runtime.decide(card.approval.id, "approved", "8080")
    yield* c.done
    expect(sent).toHaveLength(1) // answered in a moment: the person was there
  })).pipe(Effect.provide(Layer.provide(layer(path, Asking), Layer.succeed(WebPush, push)))) as Effect.Effect<void>)
})

// A long answer reads the same while the turn runs and after it ends: the live step and the kept one share one cap (STEP_RESULT_CHARS).
test.each([[1500, 1500], [5000, STEP_RESULT_CHARS]])("ask_user: an answer of %i characters shows %i live and kept", (length, shown) =>
  runWith(":memory:", Asking, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: `ask-long-${length}`, text: "start the server" })
    while (!c.events.some((e) => e._tag === "approval")) yield* Effect.sleep("10 millis")
    const card = c.events.find((e) => e._tag === "approval")!
    if (card._tag === "approval") yield* runtime.decide(card.approval.id, "approved", "x".repeat(length))
    yield* c.done
    const kept = (yield* store.messages(chat.id)).at(-1)!.steps.find((s) => s.tool === ASK_TOOL.name)!
    const live = c.events.flatMap((e) => (e._tag === "step-finished" && e.step.tool === ASK_TOOL.name && e.step.status !== "waiting" ? [e.step] : []))[0]!
    expect([live.output.length, kept.result.length]).toEqual([shown, shown])
  })))

test("ask_user: a skipped question stays on the reply as refused", () =>
  runWith(":memory:", Asking, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: "ask-2", text: "start the server" })
    while (!c.events.some((e) => e._tag === "approval")) yield* Effect.sleep("10 millis")
    const card = c.events.find((e) => e._tag === "approval")!
    if (card._tag === "approval") yield* runtime.decide(card.approval.id, "denied")
    yield* c.done
    const msgs = yield* store.messages(chat.id)
    expect(msgs.at(-1)!.steps.filter((s) => s.tool === ASK_TOOL.name).map((s) => [s.title, s.status, s.result])).toEqual([["Which port?", "refused", ""]])
    // Skipped (and expired) end the live step as refused with nothing shown.
    expect(c.events.flatMap((e) => (e._tag === "step-finished" && e.step.tool === ASK_TOOL.name && e.step.status !== "waiting" ? [[e.step.status, e.step.output]] : []))).toEqual([["refused", ""]])
  })))

// A turn that ends with its question still open (stopped here; a stall did it in QA): the question lets go at once and
// the chat rests, never "running" again. Before, the waiter sat 30 minutes and then set "running" that nothing cleared.
test("ask_user: a turn that ends with the question open leaves the chat at rest", () =>
  runWith(":memory:", Asking, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const seen: ChatStatus[] = []
    yield* Effect.forkDetach(Stream.runForEach(runtime.subscribeStatus, (s) => Effect.sync(() => s.chatId === chat.id && seen.push(s))))
    const c = yield* collect(chat.id, (e) => e._tag === "step-finished" && e.step.tool === ASK_TOOL.name && e.step.status === "refused")
    yield* runtime.send({ chatId: chat.id, clientId: "ask-open-end", text: "start the server" })
    while (!c.events.some((e) => e._tag === "approval")) yield* Effect.sleep("10 millis")
    yield* runtime.interrupt(chat.id)
    yield* c.done // the question let go (refused), not 30 minutes later
    yield* waitFor(() => Effect.succeed(seen.at(-1)?.state === "idle"))
    yield* Effect.sleep("50 millis")
    expect(seen.at(-1)?.state).toBe("idle")
  })))

// A lead that gives a teammate a task and also names it ("handed to @helper") hands the work over once.
const TaskAndMention = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const last = t.messages.at(-1)!.text
        let text = "done"
        if (last === "go") {
          await t.tools!.call("zorel_start_task", { agent: "@helper", task: "do it", reply: false })
          text = "I've handed it to @helper."
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("start_task: naming the teammate it tasked doesn't also chain it in the chat", () =>
  runWith(":memory:", TaskAndMention, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "tm-1", text: "go" })
    for (let i = 0; i < 100 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("200 millis")
    const msgs = yield* store.messages(chat.id)
    expect(msgs.map((m) => m.text)).toEqual(["go", "I've handed it to @helper."]) // no second Helper turn here
    const open = yield* store.tasks({ open: true, chatId: chat.id, limit: 10 })
    expect(open.map((t) => [t.agentId, t.taskChatId === null])).toEqual([[helper.id, false]]) // one task, the start_task's
  })))

// Work goes only to members of the chat: an agent outside it is refused, and no task is made (the user's report:
// a test chat with only Tech Leader handed work to three agents who weren't in it).
const Outsider = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const last = t.messages.at(-1)!.text
        let text = "ok"
        if (last === "delegate") {
          const r = await t.tools!.call("zorel_start_task", { agent: "@helper", task: "do it", reply: false })
          text = r.isError ? `refused: ${JSON.stringify(r.content)}` : "started"
        } else if (last === "board") {
          const r = await t.tools!.call("zorel_task", { action: "create", title: "Check the build", agent: "@helper" })
          text = r.isError ? `refused: ${JSON.stringify(r.content)}` : "created"
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("members only: start_task to an agent outside the chat is refused and makes no task", () =>
  runWith(":memory:", Outsider, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    yield* store.createAgent({ name: "Helper", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y" }) // only the lead is here
    yield* runtime.send({ chatId: chat.id, clientId: "mem-1", text: "delegate" })
    for (let i = 0; i < 300 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("100 millis")
    const msgs = yield* store.messages(chat.id)
    expect(msgs.at(-1)!.text).toContain("refused:")
    expect(msgs.at(-1)!.text).toContain('No agent \\"@helper\\" here') // not placed here (spec 041)
    expect(yield* store.tasks({ open: true, chatId: chat.id, limit: 10 })).toEqual([])
  })))

test("members only: the board's task for an agent outside the chat is refused", () =>
  runWith(":memory:", Outsider, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    yield* store.createAgent({ name: "Helper", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "mem-2", text: "board" })
    for (let i = 0; i < 300 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("100 millis")
    const msgs = yield* store.messages(chat.id)
    expect(msgs.at(-1)!.text).toContain('No agent \\"@helper\\" here') // not placed here (spec 041)
    expect(yield* store.tasks({ open: true, chatId: chat.id, limit: 10 })).toEqual([])
  })))

// The caller may hand work to itself: its long work runs in its own chat, and the answer comes back to this chat.
// Inside that task chat it can't hand itself more.
const SelfTask = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const last = t.messages.at(-1)!.text
        let text = "thanks, got it"
        if (last === "delegate self") {
          const r = await t.tools!.call("zorel_start_task", { agent: "@lead", task: "work it out" })
          text = r.isError ? `refused: ${JSON.stringify(r.content)}` : "started"
        } else if (last.startsWith("Task from")) {
          const r = await t.tools!.call("zorel_start_task", { agent: "@lead", task: "one more" })
          text = `Status: done\nResult: ${r.isError ? `refused: ${JSON.stringify(r.content)}` : "nested started"}`
        }
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("self task: a lone lead's long work runs in its own chat, its answer comes back here, and it can't hand itself more", () =>
  runWith(":memory:", SelfTask, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y", access: "workspace" }) // only the lead is here
    yield* runtime.send({ chatId: chat.id, clientId: "self-1", text: "delegate self" })
    let msgs = yield* store.messages(chat.id)
    for (let i = 0; i < 300 && msgs.length < 4; i++) {
      yield* Effect.sleep("10 millis")
      msgs = yield* store.messages(chat.id)
    }
    expect(msgs.map((m) => m.text.split("\n")[0])).toEqual(["delegate self", "started", "Status: done", "thanks, got it"])
    expect(msgs[2]!.text).toContain("[Open the task](#/chat/")
    expect(yield* store.openTasks()).toEqual([]) // reported once, and closed by its "Status: done"
    const own = (yield* store.chats()).find((c) => c.parentId === chat.id)!
    expect(own.agentIds).toEqual([lead.id]) // its own chat, for the same agent
    const inner = yield* store.messages(own.id)
    expect(inner.at(-1)!.text).toContain("refused: ")
    expect(inner.at(-1)!.text).toContain("This chat is a task already")
  })))

test("a card that gives an agent full access takes an owner's or admin's yes; anyone may say no", () =>
  runWith(":memory:", SelfTask, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const agent = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
    const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "full-1", text: "hi" })
    for (let i = 0; i < 300 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    const card = (over: object) =>
      store.addApproval({ chatId: chat.id, turnId, stepId: null, agentId: agent.id, kind: "tool", tool: "t", summary: "s", args: "", cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000, ...over } as never)
    const words = (key: string) => ({ words: { title: { key } } })
    const proposal = { proposal: { kind: "create", agents: [{ name: "New", title: "", description: "", instructions: "", model: "x/y", access: "workspace", permissions: { web: false, browser: false, grants: {}, always: [] } }] } }
    const decide = (id: string, role: "member" | "admin", outcome: "approved" | "denied" = "approved", overrides?: ReadonlyArray<{ access: "full" }>) =>
      runtime.decide(id, outcome, undefined, overrides).pipe(Effect.as("ok"), Effect.catch((e) => Effect.succeed(e._tag)), Effect.provideService(Actor, { id: "bia", role }))
    const full = yield* card(words("approval.titles.accessFull"))
    expect(yield* decide(full.id, "member")).toBe("AdminsOnly")
    expect(yield* decide(full.id, "admin")).toBe("ok") // still waiting after the refusal
    expect(yield* decide((yield* card(words("approval.titles.accessFull"))).id, "member", "denied")).toBe("ok")
    expect(yield* decide((yield* card(words("approval.titles.accessWeb"))).id, "member")).toBe("ok")
    expect(yield* decide((yield* card({ tool: "zorel_preview" })).id, "member")).toBe("AdminsOnly") // it runs a command in a shell of the server
    const team = yield* card(proposal)
    expect(yield* decide(team.id, "member", "approved", [{ access: "full" }])).toBe("AdminsOnly") // raised on the card itself
    expect(yield* decide(team.id, "member")).toBe("ok")
  })))

test("self task from an outside text asks no approval: the task runs at the level that turn has", () =>
  runWith(":memory:", SelfTask, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "", model: "x/y", access: "workspace" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id], model: "x/y", access: "workspace" })
    yield* runtime.send({ chatId: chat.id, clientId: "self-2", text: "delegate self" }, { outside: true })
    let msgs = yield* store.messages(chat.id)
    for (let i = 0; i < 300 && msgs.length < 4; i++) {
      yield* Effect.sleep("10 millis")
      msgs = yield* store.messages(chat.id)
    }
    // No card in the way: the start is "started", not a waiting approval, and the answer still comes back.
    expect(msgs.map((m) => m.text.split("\n")[0])).toEqual(["delegate self", "started", "Status: done", "thanks, got it"])
  })))

// A hand-off by mention is a task too: it lists under Tarefas with its title and who handed it over, and it closes
// when the teammate answers. A teammate whose turn fails leaves it open.
const MentionTask = (helperFails: boolean, helperReply = "summary written") =>
  Layer.succeed(Engines, {
    run: (t) =>
      Stream.unwrap(
        Effect.promise(async () => {
          const me = /## You are ([^,\n]+)/.exec(t.system)?.[1]
          if (me === "Helper" && helperFails) return Stream.make<EngineEvent[]>({ type: "error", message: "upstream timed out" })
          const last = t.messages.at(-1)!.text
          const text = me === "Lead" ? (last.includes("[Helper · teammate]") ? "wrap: all good" : "Plan ready.\n@helper please write the summary for the client") : helperReply
          return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        })
      )
  })

test("mention hand-off: a task from the lead to the teammate, closed when the teammate answers", () =>
  runWith(":memory:", MentionTask(false), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "Writes summaries.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "mt-1", text: "get the summary" })
    yield* Effect.sleep("50 millis")
    for (let i = 0; i < 200 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("100 millis")
    const [task] = yield* store.tasks({ open: false, chatId: chat.id, limit: 10 })
    expect(task && [task.agentId, task.byAgentId, task.taskChatId, task.title, task.closed]).toEqual([helper.id, lead.id, null, "please write the summary for the client", "done"])
  })))

test("mention hand-off: a teammate whose turn fails leaves its task open", () =>
  runWith(":memory:", MentionTask(true), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "Writes summaries.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "mt-2", text: "get the summary" })
    yield* Effect.sleep("50 millis")
    for (let i = 0; i < 200 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("100 millis")
    const open = yield* store.tasks({ open: true, chatId: chat.id, limit: 10 })
    expect(open.map((t) => [t.agentId, t.closed])).toEqual([[helper.id, null]])
  })))

test("mention hand-off: a teammate who reports blocked keeps its task open, with the outcome", () =>
  runWith(":memory:", MentionTask(false, "Status: blocked\nResult: no data yet.\nEvidence: none."), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "Writes summaries.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "mt-3", text: "get the summary" })
    yield* Effect.sleep("50 millis")
    for (let i = 0; i < 200 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("100 millis")
    const open = yield* store.tasks({ open: true, chatId: chat.id, limit: 10 })
    expect(open.map((t) => [t.agentId, t.closed, t.outcome])).toEqual([[helper.id, null, "blocked"]])
  })))

test("mention hand-off: a teammate who reports done closes its task", () =>
  runWith(":memory:", MentionTask(false, "Status: done\nResult: summary written.\nEvidence: none."), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "Writes summaries.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "mt-4", text: "get the summary" })
    yield* Effect.sleep("50 millis")
    for (let i = 0; i < 200 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("100 millis")
    const all = yield* store.tasks({ open: false, chatId: chat.id, limit: 10 })
    expect(all.map((t) => [t.agentId, t.closed])).toEqual([[helper.id, "done"]])
  })))

// The helper reports back to the lead who handed it over ("@lead ..."): that report opens no task for the lead.
const ReportBack = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const me = /## You are ([^,\n]+)/.exec(t.system)?.[1]
        const last = t.messages.at(-1)!.text
        const text =
          me === "Lead" ? (last.includes("[Helper · teammate]") ? "wrap: all good" : "Plan ready.\n@helper please write the summary") : me === "Helper" ? "Status: done\nResult: summary written.\n@lead the summary is ready" : "?"
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("mention hand-off: a teammate's report back to the one who asked opens no task", () =>
  runWith(":memory:", ReportBack, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "Writes summaries.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "mt-5", text: "get the summary" })
    yield* Effect.sleep("50 millis")
    for (let i = 0; i < 200 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    yield* Effect.sleep("100 millis")
    const all = yield* store.tasks({ open: false, chatId: chat.id, limit: 10 })
    expect(all.map((t) => [t.agentId, t.byAgentId])).toEqual([[helper.id, lead.id]])
  })))

// A scripted team: reply(name, its call number, all the calls so far) is what that agent says.
const Script = (calls: Map<string, number>, reply: (me: string, n: number, total: number) => string) =>
  Layer.succeed(Engines, {
    run: (t) =>
      Stream.unwrap(
        Effect.promise(async () => {
          const me = /## You are ([^,\n]+)/.exec(t.system)?.[1] ?? "?"
          const n = (calls.get(me) ?? 0) + 1
          calls.set(me, n)
          const total = [...calls.values()].reduce((a, b) => a + b, 0)
          return Stream.make<EngineEvent[]>({ type: "text", delta: reply(me, n, total) }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        })
      )
  })

const teamOf = (names: string[]) =>
  Effect.gen(function* () {
    const store = yield* Store
    return yield* Effect.forEach(names, (name) => store.createAgent({ name, instructions: `${name} works.`, model: "x/y" }))
  })

test("chain: five hand-offs, each with new work, run to the end (the depth limit used to stop them at three)", () => {
  const calls = new Map<string, number>()
  const next: Record<string, string> = { Lead: "Alpha", Alpha: "Bravo", Bravo: "Charlie", Charlie: "Delta", Delta: "Echo" }
  return runWith(":memory:", Script(calls, (me, n) => (me === "Lead" ? (n === 1 ? "@alpha step for Alpha" : "wrap: all good") : next[me] && n === 1 ? `Status: done\nResult: ${me} done.\n@${next[me]!.toLowerCase()} step for ${next[me]}` : "Status: done\nResult: wrapped up.")), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const team = yield* teamOf(["Lead", "Alpha", "Bravo", "Charlie", "Delta", "Echo"])
    const chat = yield* store.createChat({ projectId: null, agentIds: team.map((a) => a.id), model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "chain-1", text: "start the relay" })
    yield* waitFor(() => Effect.sync(() => calls.get("Echo") === 1))
    yield* Effect.sleep("100 millis")
    const all = yield* store.tasks({ open: false, chatId: chat.id, limit: 20 })
    expect(all.map((t) => t.title).sort()).toEqual(["step for Alpha", "step for Bravo", "step for Charlie", "step for Delta", "step for Echo"])
    expect(all.every((t) => t.closed === "done")).toBe(true)
  }))
})

test("chain: the same open hand-off asked again doesn't run; the chain says so (repeat)", () => {
  const calls = new Map<string, number>()
  return runWith(":memory:", Script(calls, (me) => (me === "Lead" ? "@helper write the summary" : "Status: blocked\nResult: no data yet.\n@lead I need the data first.")), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const [lead, helper] = yield* teamOf(["Lead", "Helper"])
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead!.id, helper!.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "chain-2", text: "get the summary" })
    yield* waitFor(() => Effect.sync(() => (calls.get("Lead") ?? 0) >= 2))
    yield* Effect.sleep("100 millis")
    expect(calls.get("Helper")).toBe(1) // the second ask ("write the summary" again, still open) never ran
    const open = yield* store.tasks({ open: true, chatId: chat.id, limit: 10 })
    expect(open.map((t) => [t.title, t.outcome])).toEqual([["write the summary", "blocked"]])
  }))
})

test("chain: three rounds in a row with no progress stop it (stall), and say why", () => {
  const calls = new Map<string, number>()
  // Lead's turns: 1 opens round 1; each round's three answers bring three turns back to Lead (2-4, 5-7, 8-10), so the
  // round opened by the turn after each round's last answer is 4 (round 2), 7 (round 3) and 10 (round 4).
  const opens: Record<number, number> = { 1: 1, 4: 2, 7: 3, 10: 4 }
  const round = (k: number) => `@alpha round ${k}\n@bravo round ${k}\n@charlie round ${k}`
  return runWith(":memory:", Script(calls, (me, n) => (me === "Lead" ? (opens[n] ? round(opens[n]!) : "wrap: waiting") : `Status: partial\nResult: not yet (try ${n}).\n@lead I need more.`)), Effect.gen(function* () {
    // (each answer differs, so the same-reply brake stays out of this stall test)
    const store = yield* Store
    const runtime = yield* Runtime
    const [lead, alpha, bravo, charlie] = yield* teamOf(["Lead", "Alpha", "Bravo", "Charlie"])
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead!.id, alpha!.id, bravo!.id, charlie!.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "chain-3", text: "start" })
    yield* waitFor(() => Effect.sync(() => (calls.get("Lead") ?? 0) >= 10))
    yield* Effect.sleep("150 millis")
    // Three rounds ran in full, three answers each: each round counts once, so three partial answers don't stop it.
    // The fourth round is never queued.
    expect([calls.get("Alpha"), calls.get("Bravo"), calls.get("Charlie"), calls.get("Lead")]).toEqual([3, 3, 3, 10])
    const open = yield* store.tasks({ open: true, chatId: chat.id, limit: 20 })
    expect(open.map((t) => t.outcome).sort()).toEqual(Array(9).fill("partial"))
    expect(open.some((t) => t.title === "round 4")).toBe(false)
  }))
})

test("chain: the same work asked again after its task closed as done is a repeat, not new work", () => {
  const calls = new Map<string, number>()
  return runWith(":memory:", Script(calls, (me) => (me === "Lead" ? "@helper write the summary" : "Status: done\nResult: written.\n@lead thanks.")), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const [lead, helper] = yield* teamOf(["Lead", "Helper"])
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead!.id, helper!.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "chain-6", text: "get the summary" })
    yield* waitFor(() => Effect.sync(() => (calls.get("Lead") ?? 0) >= 2))
    yield* Effect.sleep("100 millis")
    expect(calls.get("Helper")).toBe(1) // the lead asks again after the helper's "done": the work is closed, so it doesn't run
    const all = yield* store.tasks({ open: false, chatId: chat.id, limit: 10 })
    expect(all.map((t) => [t.title, t.closed])).toEqual([["write the summary", "done"]])
  }))
})

test("chain: a budget of 30 chained turns stops work that keeps passing on; outside text doesn't start it again, your message does", () => {
  const calls = new Map<string, number>()
  const total = () => [...calls].reduce((a, [me, n]) => (me === "?" ? a : a + n), 0) // the team's turns, not background calls
  // Alpha and Bravo close each other's step as done and pass the next one on: every answer is progress, so the budget stops it.
  const reply = (me: string, _n: number, all: number) =>
    me === "Lead" ? `@alpha step ${all}` : `Status: done\nResult: ${all} done.\n@${me === "Alpha" ? "bravo" : "alpha"} step ${all}`
  return runWith(":memory:", Script(calls, reply), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const [lead, alpha, bravo] = yield* teamOf(["Lead", "Alpha", "Bravo"])
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead!.id, alpha!.id, bravo!.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "chain-4", text: "keep going" })
    yield* waitFor(() => Effect.sync(() => total() >= 31))
    yield* Effect.sleep("150 millis")
    const stopped = total()
    expect(stopped).toBe(31) // the first turn of yours, then 30 chained turns: the budget stops it
    // Text from outside (a webhook) runs its own turn and stops at the budget: the count is not reset.
    yield* runtime.send({ chatId: chat.id, clientId: "chain-5", text: "webhook says hi" }, { outside: true })
    yield* Effect.sleep("150 millis")
    expect(total()).toBe(stopped + 1)
    // Your message starts the budget again, and the ping-pong runs on.
    yield* runtime.send({ chatId: chat.id, clientId: "chain-7", text: "again" })
    yield* waitFor(() => Effect.sync(() => total() > stopped + 20))
    expect(total()).toBeGreaterThan(stopped + 20)
  }))
})

// Lead hands over by mention; the helper answers; the lead gets the wrap-up turn. A follow-up with no mention after
// you spoke to the helper goes on with the helper.
const Team = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const me = /## You are ([^,\n]+)/.exec(t.system)?.[1]
        const last = t.messages.at(-1)!.text
        const text =
          me === "Lead" ? (last.includes("[Helper · teammate]") ? "wrap: all good" : "@helper please do it") : me === "Helper" ? `helper on: ${last.split("\n").at(-1)}` : "?"
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("teams: the agent that handed over by mention wraps up; a follow-up stays with the teammate you spoke to", () =>
  runWith(":memory:", Team, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "Helps.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    const settle = Effect.gen(function* () {
      yield* Effect.sleep("50 millis")
      for (let i = 0; i < 200 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
      yield* Effect.sleep("100 millis")
    })
    yield* runtime.send({ chatId: chat.id, clientId: "w-1", text: "get it done" })
    yield* settle
    const who = (id: string | null) => (id === lead.id ? "Lead" : id === helper.id ? "Helper" : "you")
    let msgs = yield* store.messages(chat.id)
    expect(msgs.map((m) => `${who(m.agentId)}: ${m.text}`)).toEqual(["you: get it done", "Lead: @helper please do it", "Helper: helper on: @helper please do it", "Lead: wrap: all good"])
    // The round and the chain's budget live in the database (a restart keeps them): closed, two chained turns spent.
    expect(yield* store.openRounds(chat.id)).toEqual([])
    expect((yield* store.chainOf(chat.id)).spent).toBe(2)
    yield* runtime.send({ chatId: chat.id, clientId: "w-2", text: "@helper one more" })
    yield* settle
    yield* runtime.send({ chatId: chat.id, clientId: "w-3", text: "and another" })
    yield* settle
    msgs = yield* store.messages(chat.id)
    expect(msgs.slice(-2).map((m) => `${who(m.agentId)}: ${m.text}`)).toEqual(["you: and another", "Helper: helper on: and another"])
  })))

// Spec 035 FR-1.2: a teammate woken with nothing to do passes: no reply is kept, its hand-off task is dropped, and
// the asker still wraps up (the round counts the pass as an answer).
const Passing = Layer.succeed(Engines, {
  run: (t) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const me = /## You are ([^,\n]+)/.exec(t.system)?.[1]
        const last = t.messages.at(-1)!.text
        if (me === "Helper") {
          await t.tools!.call("zorel_pass", { reason: "only thanked" })
          return Stream.make<EngineEvent[]>({ type: "text", delta: "ignored" }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        }
        const text = last.includes("· teammate]") || last === "" ? "wrap" : "thanks for the numbers @helper"
        return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
      })
    )
})

test("pass: a teammate with nothing to do leaves no reply, its task is dropped, the asker wraps up", () =>
  runWith(":memory:", Passing, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", instructions: "Helps.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: "p-1", text: "go" })
    yield* Effect.sleep("50 millis")
    for (let i = 0; i < 200 && runtime.busy(chat.id); i++) yield* Effect.sleep("10 millis")
    const msgs = yield* store.messages(chat.id)
    expect(msgs.map((m) => m.text)).toEqual(["go", "thanks for the numbers @helper", "", "wrap"])
    expect(msgs[2]!.steps.map((s) => s.tool)).toContain("zorel_pass")
    expect((yield* store.tasks({ open: true, chatId: chat.id, limit: 10 })).length).toBe(0)
  })))

// Spec 035: each model request the engine reports is a row with its own tokens; an engine that reports none leaves
// one estimated row for the whole turn.
const TwoCalls = Layer.succeed(Engines, {
  run: (t) =>
    t.messages.at(-1)!.text === "plain"
      ? Stream.make<EngineEvent[]>({ type: "text", delta: "ok" }, { type: "done", usage: { inputTokens: 7, outputTokens: 3 } })
      : Stream.make<EngineEvent[]>(
          { type: "text", delta: "a" }, { type: "call", usage: { inputTokens: 10, outputTokens: 2, cachedTokens: 4 } },
          { type: "text", delta: "b" }, { type: "call", usage: { inputTokens: 5, outputTokens: 1 } },
          { type: "done", usage: { inputTokens: 15, outputTokens: 3, cachedTokens: 4 } }
        )
})

test("model calls: one row per request the engine reports; none reported, one estimated row", () =>
  runWith(":memory:", TwoCalls, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const a = yield* store.createAgent({ name: "Solo", instructions: "", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "mc-1", text: "two" })
    yield* waitFor(() => Effect.map(store.turnRow(turnId), (r) => r?.state === "completed"))
    const rows = yield* store.modelCallsOf([turnId])
    expect(rows.map((r) => [r.seq, r.inputTokens, r.outputTokens, r.cachedTokens, r.estimated])).toEqual([[0, 10, 2, 4, false], [1, 5, 1, 0, false]])
    expect(rows[0]!.endedAt).toBeLessThanOrEqual(rows[1]!.startedAt)
    const plain = yield* runtime.send({ chatId: chat.id, clientId: "mc-2", text: "plain" })
    yield* waitFor(() => Effect.map(store.turnRow(plain.turnId), (r) => r?.state === "completed"))
    expect((yield* store.modelCallsOf([plain.turnId])).map((r) => [r.inputTokens, r.outputTokens, r.estimated])).toEqual([[7, 3, true]])
  })))

// A reply that never gets its engine's total (stopped, cut by the pause, dropped) spent what its requests say.
const NeverDone = (asked: { n: number }) =>
  Layer.succeed(Engines, {
    run: (t) => {
      asked.n++
      const call: EngineEvent = { type: "call", usage: { inputTokens: 1000, outputTokens: 100, cachedTokens: 400 } }
      if (t.messages.at(-1)!.text === "drop" && asked.n === 1) return Stream.make<EngineEvent[]>(call, { type: "error", message: "socket hang up", failure: { reason: "network" } })
      return t.messages.at(-1)!.text === "drop"
        ? Stream.make<EngineEvent[]>({ type: "text", delta: "ok" }, call, { type: "done", usage: { inputTokens: 1000, outputTokens: 100, cachedTokens: 400 } })
        : Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "part" }, call), Stream.never)
    }
  })
test("a reply stopped, cut or tried again counts what its requests spent, the same on the turn, the message and the agent's budget", async () => {
  const COST = (600 * 2 + 400 * 0.1 + 100 * 10) / 1_000_000
  for (const [way, times] of [["stop", 1], ["pause, then stop", 1], ["pause, resume, then stop", 2], ["drop", 2]] as const) {
    const asked = { n: 0 }
    await runWith(":memory:", NeverDone(asked), Effect.gen(function* () {
      const [store, runtime] = [yield* Store, yield* Runtime]
      const a = yield* store.createAgent({ name: "Solo", instructions: "", model: "anthropic/claude-sonnet-5-5" })
      const chat = yield* store.createChat({ projectId: null, agentIds: [a.id], model: a.model })
      const { turnId } = yield* runtime.send({ chatId: chat.id, clientId: "u", text: way })
      const wrote = (n: number) => Effect.andThen(waitFor(() => Effect.sync(() => asked.n === n)), Effect.sleep("250 millis"))
      if (way !== "drop") {
        yield* wrote(1)
        if (way !== "stop") yield* runtime.setPaused(true)
        if (way === "pause, resume, then stop") yield* Effect.andThen(runtime.setPaused(false), wrote(2))
        yield* runtime.interrupt(chat.id)
      }
      yield* waitFor(() => Effect.map(store.turnRow(turnId), (r) => r?.endedAt !== null))
      const turn = (yield* store.turnRow(turnId))!
      const reply = (yield* store.messages(chat.id)).at(-1)!
      expect([way, turn.inputTokens, turn.outputTokens, turn.cachedTokens]).toEqual([way, 1000 * times, 100 * times, 400 * times])
      expect([reply.inputTokens, reply.outputTokens]).toEqual([1000 * times, 100 * times])
      expect(turn.cost).toBeCloseTo(COST * times, 10)
      expect(reply.cost).toBe(turn.cost)
      expect(yield* store.agentTokensSince(a.id, 0)).toBe(1100 * times)
      expect((yield* store.modelCallsOf([turnId])).map((c) => c.inputTokens)).toEqual(Array.from({ length: times }, () => 1000))
    }))
  }
})

let routerSaw = ""
// A message naming no one is the lead's (spec 058); one calling a team goes to the router's pick (here the helper), with a note saying so.
const Routed = Layer.succeed(Engines, {
  run: (t) => {
    const last = t.messages.at(-1)!.text
    const me = /## You are ([^,\n]+)/.exec(t.system)?.[1]
    if (last.startsWith("You route a message")) routerSaw = last
    const text = last.startsWith("You route a message") ? '{"handle": "helper", "reason": "its remit"}' : `${me}: on it`
    return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
  }
})

test("router: a message naming no one is the lead's; an @team call goes to the teammate the router picks", () =>
  runWith(":memory:", Routed, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Lead", instructions: "Leads.", model: "x/y" })
    const helper = yield* store.createAgent({ name: "Helper", title: "Writes tests", instructions: "Helps.", model: "x/y" })
    const chat = yield* store.createChat({ projectId: null, agentIds: [lead.id, helper.id], model: "x/y" })
    yield* store.createTeam({ name: "Squad", projectId: null, agentIds: [lead.id, helper.id] })
    const plain = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: "r-0", text: "we need tests for sum" })
    yield* plain.done
    expect([(yield* store.messages(chat.id)).at(-1)!.text, routerSaw]).toEqual(["Lead: on it", ""])
    const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
    yield* runtime.send({ chatId: chat.id, clientId: "r-1", text: "@squad we need tests for sum" })
    yield* c.done
    const note = c.events.find((e) => e._tag === "handoff")
    expect(note?._tag === "handoff" && [note.via, note.to, note.reason]).toEqual(["route", [helper.id], "Squad · its remit"])
    expect((yield* store.messages(chat.id)).at(-1)!.text).toBe("Helper: on it")
    // Spec 035 FR-1.4: the router sees what each agent can use, and the pick is kept on the turn.
    expect(routerSaw).toContain("@helper: Writes tests · uses: web, browser")
    expect((yield* store.turnRow(note?._tag === "handoff" ? note.turnId : ""))!.routeNote).toBe("Squad · its remit")
  })))

// Settings › General › "Agents working at once": over the limit a chat keeps its turn queued and waits in line; when a
// chat at work ends (here: stopped), the one waiting starts on its own.
test("a limit on chats at work: over it a chat waits for a free slot, then starts by itself", () =>
  runWith(":memory:", Hanging, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const stateOf = (chatId: string) => store.activeTurns(chatId).pipe(Effect.map((ts) => ts.map((t) => t.state)))
    const until = (chatId: string, state: string) =>
      Effect.gen(function* () {
        for (let i = 0; i < 100; i++) {
          if ((yield* stateOf(chatId)).includes(state as never)) return
          yield* Effect.sleep("20 millis")
        }
        throw new Error(`${chatId} never reached ${state}`)
      })
    yield* runtime.setMaxRunning(1)
    const a = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const b = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    yield* runtime.send({ chatId: a.id, clientId: crypto.randomUUID(), text: "first" })
    yield* until(a.id, "running")
    yield* runtime.send({ chatId: b.id, clientId: crypto.randomUUID(), text: "second" })
    yield* Effect.sleep("150 millis")
    expect(yield* stateOf(b.id)).toEqual(["queued"]) // the one slot is taken: it waits
    yield* runtime.interrupt(a.id)
    yield* until(b.id, "running") // the slot freed: it started without being sent again
    yield* runtime.interrupt(b.id)
  })))

// Per-agent token limits, Retry and archive. The engine reports a big reply the first time it runs, then echoes.
const BigThenEcho = () => {
  let calls = 0
  return Layer.succeed(Engines, {
    run: (t) => {
      calls++
      if (calls === 1) return Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "long" }, { type: "usage", usage: { inputTokens: 5000, outputTokens: 10, cachedTokens: 0 } }), Stream.never)
      return Stream.make<EngineEvent[]>({ type: "text", delta: `again: ${t.messages.at(-1)!.text}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
    }
  })
}
const Spends = Layer.succeed(Engines, {
  run: () => Stream.make<EngineEvent[]>({ type: "text", delta: "ok" }, { type: "done", usage: { inputTokens: 1500, outputTokens: 0 } })
})
const replies = (chatId: string) =>
  Effect.gen(function* () {
    const store = yield* Store
    for (let i = 0; i < 100; i++) {
      const ms = (yield* store.messages(chatId)).filter((m) => m.role === "assistant")
      if (ms.length) return ms
      yield* Effect.sleep("20 millis")
    }
    return []
  })
const nthReply = (chatId: string, n: number) =>
  Effect.gen(function* () {
    const store = yield* Store
    for (let i = 0; i < 100; i++) {
      const ms = (yield* store.messages(chatId)).filter((m) => m.role === "assistant")
      if (ms.length >= n) return ms
      yield* Effect.sleep("20 millis")
    }
    return (yield* store.messages(chatId)).filter((m) => m.role === "assistant")
  })

test("a reply past its agent's token limit stops there; Retry has the agent answer again", () =>
  runWith(":memory:", BigThenEcho(), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const a = yield* store.createAgent({ name: "Writer", instructions: "", model: "x/y" })
    yield* store.updateAgent(a.id, { replyTokens: 1000 })
    const chat = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "write it all" })
    const [first] = yield* replies(chat.id)
    expect(first).toMatchObject({ error: ErrorCode.replyLimit, text: "long", agentId: a.id, inputTokens: 5000, outputTokens: 10 }) // stopped with what it had
    yield* runtime.retry(chat.id, first!.id)
    const all = yield* nthReply(chat.id, 2)
    // The same agent answers again, seeing what it already wrote (its partial reply is in the conversation).
    expect(all.at(-1)).toMatchObject({ error: null, agentId: a.id, text: "again: long" })
  })))

// Token budget per period (the agent's tokenBudget and budgetPeriod). With no history a turn reserves 2000; a running turn holds
// its reservation until it ends, and the tokens it used count from the store after that.
test("a token budget: running turns hold their reservation; one that doesn't fit is refused until a running turn ends", () =>
  runWith(":memory:", Hanging, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const a = yield* store.createAgent({ name: "Budgeted", instructions: "", model: "x/y" })
    yield* store.updateAgent(a.id, { tokenBudget: 5000, budgetPeriod: "month" })
    const newChat = () => store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    const running = (chatId: string) => store.activeTurns(chatId).pipe(Effect.map((ts) => ts.some((t) => t.state === "running")))
    const send = (chatId: string) => runtime.send({ chatId, clientId: crypto.randomUUID(), text: "work" })
    const first = yield* newChat()
    const second = yield* newChat()
    const third = yield* newChat()
    const fourth = yield* newChat()
    yield* send(first.id)
    yield* waitFor(() => running(first.id))
    yield* send(second.id) // 2000 + 2000 fits 5000
    yield* waitFor(() => running(second.id))
    yield* send(third.id) // 4000 held + 2000 is over 5000: it doesn't start
    expect((yield* replies(third.id))[0]).toMatchObject({ error: ErrorCode.budgetLimit, text: "" })
    expect(yield* running(third.id)).toBe(false)
    yield* runtime.interrupt(first.id) // its reservation goes back
    yield* waitFor(() => running(first.id).pipe(Effect.map((r) => !r)))
    yield* send(fourth.id)
    yield* waitFor(() => running(fourth.id))
    yield* runtime.interrupt(second.id)
    yield* runtime.interrupt(fourth.id)
  })))

// The tokens a turn used count against the budget once it has ended (Spends: 1500 a turn).
test("a token budget counts what the turns used: the next turn doesn't fit once they use up the room", () =>
  runWith(":memory:", Spends, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const a = yield* store.createAgent({ name: "Budgeted", instructions: "", model: "x/y" })
    yield* store.updateAgent(a.id, { tokenBudget: 2000, budgetPeriod: "day" })
    const first = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    const second = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    yield* runtime.send({ chatId: first.id, clientId: crypto.randomUUID(), text: "one" }) // reserves 2000: fits
    yield* nthReply(first.id, 1)
    yield* runtime.send({ chatId: second.id, clientId: crypto.randomUUID(), text: "two" }) // 1500 used + 2000 is over 2000
    expect((yield* replies(second.id))[0]).toMatchObject({ error: ErrorCode.budgetLimit })
  })))

// A failed turn gives its reservation back: the next turn of the agent fits the same budget again.
test("a token budget: a turn that fails releases its reservation", () =>
  runWith(":memory:", Failing, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const a = yield* store.createAgent({ name: "Budgeted", instructions: "", model: "x/y" })
    yield* store.updateAgent(a.id, { tokenBudget: 2000, budgetPeriod: "month" })
    const first = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    const second = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    yield* runtime.send({ chatId: first.id, clientId: crypto.randomUUID(), text: "one" })
    expect((yield* nthReply(first.id, 1))[0]?.error).toBe("upstream timed out")
    yield* runtime.send({ chatId: second.id, clientId: crypto.randomUUID(), text: "two" })
    expect((yield* nthReply(second.id, 1))[0]?.error).toBe("upstream timed out") // not refused: the first gave its 2000 back
  })))

test("an archived agent answers no one in its chats, and nothing answers in its place (spec 015)", () =>
  runWith(":memory:", Echo, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const a = yield* store.createAgent({ name: "Gone", instructions: "", model: "x/y" })
    yield* store.updateAgent(a.id, { archivedAt: Date.now() })
    const chat = yield* store.createChat({ projectId: null, agentIds: [a.id], model: "x/y" })
    const sent = yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hello" }).pipe(Effect.flip)
    expect(sent._tag).toBe("ChatNeedsAgent") // the app asks who continues; the message isn't saved meanwhile
    expect(yield* store.messages(chat.id)).toEqual([])
  })))

// Quiet learning (consolidate "quiet"): a short chat learns on the provider's small model, leaves its summary and
// window alone, and never takes a message it already learned from as evidence again.
const learnerModels: string[] = []
const Learner = Layer.succeed(Engines, {
  run: (t) => {
    learnerModels.push(t.model)
    const text = t.messages.at(-1)!.text
    const tabs = /#(\d+) \[user\]( \(learned\))? I prefer tabs/.exec(text)
    const fact = tabs?.[2] ? "Uses tabs in every project" : "Prefers tabs over spaces" // a second try on a learned message
    const reply = { summary: "", memories: tabs ? [{ scope: "user", text: fact, keywords: "indent", evidence: [Number(tabs[1])] }] : [] }
    return Stream.make<EngineEvent[]>({ type: "text", delta: JSON.stringify(reply) }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
  }
})

test("quiet learning: a short chat learns on the small model; the summary stays; a learned message is never evidence again", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/sonnet" })
        const say = (role: "user" | "assistant", text: string) =>
          Effect.andThen(Effect.sleep("2 millis"), store.addMessage({ chatId: chat.id, role, agentId: null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 }))
        yield* say("user", "I prefer tabs over spaces")
        yield* say("assistant", "Noted.")
        expect(yield* consolidate(chat.id, "quiet")).toMatchObject({ learnedUntil: 0 }) // under QUIET_MIN: no call
        expect(learnerModels).toEqual([])
        yield* say("user", "thanks")
        const after = yield* consolidate(chat.id, "quiet")
        expect(learnerModels).toEqual(["claude-cli/haiku"])
        expect(after.summary).toBe("")
        expect(after.summaryUntil).toBe(0)
        expect(after.learnedUntil).toBeGreaterThan(0)
        expect((yield* store.memories()).map((m) => [m.text, m.state])).toEqual([["Prefers tabs over spaces", "active"]]) // kept at once
        yield* consolidate(chat.id, "quiet") // nothing new since: no call
        expect(learnerModels.length).toBe(1)
        yield* say("assistant", "Anything else?")
        yield* say("user", "no")
        yield* say("assistant", "Bye.")
        yield* consolidate(chat.id, "quiet") // reads the tabs message again, as context only
        expect(learnerModels.length).toBe(2)
        expect((yield* store.memories()).map((m) => m.text)).toEqual(["Prefers tabs over spaces"])
        // A model chosen in Settings learns instead of the automatic one.
        yield* store.setPreference("memoryModel", "anthropic/claude-haiku-5-5")
        for (const t of ["more", "words", "here"]) yield* say(t === "words" ? "assistant" : "user", t)
        yield* consolidate(chat.id, "quiet")
        expect(learnerModels.at(-1)).toBe("anthropic/claude-haiku-5-5")
      })
    ).pipe(Effect.provide(layer(":memory:", Learner)))
  ))

// Tools offered only when useful: reading ones wait for something to read; writing ones stay.
const offered: string[][] = []
const ToolLister = Layer.succeed(Engines, {
  run: (t) => {
    offered.push((t.tools?.defs ?? []).map((d) => d.name))
    return Stream.make<EngineEvent[]>({ type: "text", delta: "ok" }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
  }
})

test("reading tools come once there's something to read: pages, skills, memories past the prompt", () =>
  runWith(":memory:", ToolLister, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
    const turnOnce = (text: string) =>
      Effect.gen(function* () {
        const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
        yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text })
        yield* c.done
      })
    yield* turnOnce("hi")
    const first = offered.at(-1)!
    for (const idle of ["zorel_knowledge_search", "zorel_knowledge_read", "zorel_read_skill", "zorel_search_memories"]) expect(first).not.toContain(idle)
    for (const kept of ["zorel_knowledge_write", "zorel_propose_skill"]) expect(first).toContain(kept)
    yield* store.savePage({ scope: "user", title: "Notes", body: "x" })
    yield* store.addMemory({ scope: "user", kind: "skill", title: "Release", text: "1. tag", state: "active", origin: "manual", chatId: null })
    yield* turnOnce("again")
    for (const now of ["zorel_knowledge_search", "zorel_knowledge_read", "zorel_read_skill"]) expect(offered.at(-1)!).toContain(now)
  })))

// The facts kept before the map existed are filed on it in batches, once (a cursor keeps them from being read again).
let mapCalls = 0
const Mapper = Layer.succeed(Engines, {
  run: (t) => {
    mapCalls++
    const n = (t.messages.at(-1)!.text.match(/^#\d+/gm) ?? []).length
    const items = Array.from({ length: n }, (_, i) => ({ n: i + 1, entities: [{ name: "Deploy", type: "subject" }, { name: "Vercel", type: "concept" }], relations: [["Deploy", "goes to", "Vercel"]] }))
    return Stream.make<EngineEvent[]>({ type: "text", delta: `ok ${JSON.stringify({ items })}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
  }
})

test("earlier facts go on the map once, on the small model", () =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        const p = yield* store.createProject({ name: "Zorel", brief: "" })
        yield* store.createChat({ projectId: p.id, agentIds: [(yield* plainAgent(store)).id], model: "claude-cli/sonnet" })
        for (const text of ["Deploys go to Vercel", "Deploys happen on Fridays", "Previews deploy on Vercel"]) yield* store.addMemory({ scope: `project:${p.id}`, text, state: "active", origin: "manual", chatId: null })
        yield* Effect.sleep("2 millis")
        expect(yield* mapEarlierFacts()).toBe(3)
        expect(mapCalls).toBe(1) // one batch
        const map = yield* store.entitiesIn([`project:${p.id}`])
        expect(map.map((e) => [e.name, Number(e.facts)]).sort()).toEqual([["Deploy", 3], ["Vercel", 3], ["Zorel", 3]])
        expect(yield* mapEarlierFacts()).toBe(0) // nothing left: no call
        expect(mapCalls).toBe(1)
      })
    ).pipe(Effect.provide(layer(":memory:", Mapper)))
  ))

test("quietly (spec 011): a failure in background work is logged once with the chat; busy, gone and fine say nothing", async () => {
  const lines: string[] = []
  const capture = Logger.formatLogFmt.pipe(Logger.map((l) => lines.push(l)))
  const run = (e: Effect.Effect<unknown, unknown>) => Effect.runPromise(e.pipe(quietly("consolidation", "chat-1"), Effect.provide(Logger.layer([capture]))))
  await run(Effect.fail(new Busy()))
  await run(Effect.fail(new NotFound()))
  await run(Effect.succeed(1))
  expect(lines).toEqual([])
  await run(Effect.die(new Error("disk is full")))
  await run(Effect.fail(new Error("no model answered")))
  expect(lines).toHaveLength(2)
  expect(lines[0]).toContain("consolidation failed")
  expect(lines[0]).toContain("chat-1")
  expect(lines[0]).toContain("disk is full")
  expect(lines[1]).toContain("no model answered")
})

test("closing the runtime stops its background work: nothing reads or writes the database after it closes", async () => {
  const lines: string[] = []
  const capture = Logger.formatLogFmt.pipe(Logger.map((l) => lines.push(l)))
  await Effect.runPromise(
    Effect.gen(function* () {
      yield* Effect.scoped(Layer.build(layer(":memory:", Echo))) // the runtime starts, then closes with its database
      yield* TestClock.adjust("2 minutes") // past the memory map's backfill (20 s) and its first sleep (1 min)
      yield* TestClock.withLive(Effect.sleep("50 millis")) // anything still alive gets to run
    }).pipe(Effect.provide([TestClock.layer(), Logger.layer([capture])]))
  )
  expect(lines.filter((l) => l.includes("failed"))).toEqual([])
})

test("release (spec 011): a deleted chat's open stream ends, and it can't be subscribed again", () =>
  runWith(":memory:", Echo, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "a/m" })
    yield* sendAndWait(chat.id, "hi") // the hub exists and has had events
    const ready = yield* Deferred.make<void>()
    const open = yield* runtime.subscribeChat(chat.id).pipe(
      Stream.tap((e) => (e._tag === "snapshot" ? Deferred.succeed(ready, undefined) : Effect.void)),
      Stream.runDrain,
      Effect.forkChild
    )
    yield* Deferred.await(ready)
    yield* store.removeChat(chat.id)
    yield* runtime.release(chat.id)
    const ended = yield* Fiber.join(open).pipe(Effect.timeout("1 second"), Effect.exit)
    expect(Exit.isSuccess(ended)).toBe(true) // the stream ended by itself, not by the timeout
    const again = yield* runtime.subscribeChat(chat.id).pipe(Stream.runDrain, Effect.exit)
    expect(Exit.isFailure(again)).toBe(true)
  })))

// The session outlives the turn and asks on its own, as Codex and Claude do.
test("Stop refuses the approval a native call of the turn still waits on, and closes its card", () => {
  const answers: boolean[] = []
  const asking = Layer.succeed(Engines, {
    run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
    hasSession: () => true,
    open: (o) => Effect.succeed({
      alive: () => true,
      close: Effect.void,
      turn: () => {
        Effect.runFork(Effect.map(o.approve({ kind: "command", tool: "shell", summary: "Run x", args: "x", cwd: null }), (ok) => answers.push(ok)))
        return Stream.never
      }
    })
  })
  return runWith(":memory:", asking, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const chat = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "codex-cli/default" })
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "go" })
    yield* waitFor(() => Effect.map(store.openApprovals(chat.id), (open) => open.length === 1))
    yield* runtime.interrupt(chat.id)
    yield* waitFor(() => Effect.sync(() => answers.length === 1))
    expect(answers).toEqual([false])
    expect(yield* store.openApprovals(chat.id)).toEqual([])
  }))
})

test("full access given while a reply runs counts at once: its next native call goes on without a card", () => {
  const answers: boolean[] = []
  let ask: () => void = () => {}
  const asking = Layer.succeed(Engines, {
    run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
    hasSession: () => true,
    open: (o) => Effect.succeed({
      alive: () => true,
      close: Effect.void,
      turn: () => {
        ask = () => void Effect.runFork(Effect.map(o.approve({ kind: "command", tool: "shell", summary: "Run x", args: "x", cwd: null }), (ok) => answers.push(ok)))
        ask()
        return Stream.never
      }
    })
  })
  return runWith(":memory:", asking, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const agent = yield* plainAgent(store)
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "codex-cli/default" })
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "go" })
    yield* waitFor(() => Effect.map(store.openApprovals(chat.id), (open) => open.length === 1)) // not full yet: it asks
    yield* store.updateAgent(agent.id, { access: "full" })
    ask()
    yield* waitFor(() => Effect.sync(() => answers.length === 1))
    expect(answers).toEqual([true])
    expect((yield* store.openApprovals(chat.id)).length).toBe(1) // only the first card, still the person's to answer
    yield* runtime.interrupt(chat.id)
  }))
})

// Sessions that hang after a word and remember the folder each agent was given, and the last prompt it got.
const Places = (cwds: Record<string, string>, prompts: Record<string, string> = {}) =>
  Layer.succeed(Engines, {
    run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
    hasSession: () => true,
    open: (o) => {
      const who = o.system.includes("You are Bee") ? "bee" : "lee"
      cwds[who] = o.cwd
      return Effect.succeed({
        alive: () => true,
        close: Effect.void,
        turn: (t) => {
          prompts[who] = t.prompt
          return Stream.concat(Stream.make<EngineEvent[]>({ type: "text", delta: "part" }), Stream.never)
        }
      })
    }
  })
const twoWriters = (folder: string) =>
  Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lee = yield* store.createAgent({ name: "Lee", instructions: "I am Lee", model: "claude-cli/haiku" })
    const bee = yield* store.createAgent({ name: "Bee", instructions: "I am Bee", model: "claude-cli/haiku" })
    const project = yield* store.createProject({ name: "app", brief: "", path: folder })
    const chat = yield* store.createChat({ projectId: project.id, agentIds: [lee.id, bee.id], model: "claude-cli/haiku" })
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "@lee @bee slow" })
    return { store, runtime, chat, lee, bee }
  })

test("two agents that edit the same git project at once: the second works in a worktree of its own", () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-par-"))
  Bun.spawnSync(["git", "init", "-q"], { cwd: repo })
  Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo })
  const cwds: Record<string, string> = {}
  return runWith(":memory:", Places(cwds), Effect.gen(function* () {
    const { store, runtime, chat, bee } = yield* twoWriters(repo)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.filter((t) => t.state === "running").length === 2))
    const own = Object.entries((yield* store.chat(chat.id))!.agentWorktrees)
    expect(own).toHaveLength(1)
    const [agentId, wt] = own[0]!
    const [mine, other] = agentId === bee.id ? ["bee", "lee"] : ["lee", "bee"]
    expect(cwds[mine]).toBe(wt.path)
    expect(cwds[other]).toBe(repo)
    expect(wt.branch).toStartWith("zorel/")
    yield* runtime.interrupt(chat.id)
  }))
})

test("two agents that edit the same folder without git: the second waits for the first", () => {
  const folder = mkdtempSync(join(tmpdir(), "zorel-nogit-"))
  return runWith(":memory:", Places({}), Effect.gen(function* () {
    const { store, runtime, chat } = yield* twoWriters(folder)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.some((t) => t.state === "running")))
    yield* Effect.sleep("100 millis")
    const turns = yield* store.activeTurns(chat.id)
    expect(turns.map((t) => t.state).sort()).toEqual(["queued", "running"])
    expect((yield* store.chat(chat.id))!.agentWorktrees).toEqual({})
    // The first one stops: the second starts in the same folder.
    yield* runtime.interrupt(chat.id, turns.find((t) => t.state === "running")!.id)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.length === 1 && ts[0]!.state === "running"))
    yield* runtime.interrupt(chat.id)
  }))
})

// Spec 017: the Installer's SSH tools. Fake OpenSSH programs on PATH stand in for a real host.
const fakeOpenSsh = () => {
  const bin = mkdtempSync(join(tmpdir(), "zorel-fake-openssh-"))
  const ran = join(bin, "ran")
  const script = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`)
    require("node:fs").chmodSync(join(bin, name), 0o755)
  }
  // -f <file> makes the key pair; -l -f - prints a fingerprint.
  script("ssh-keygen", 'for a in "$@"; do if [ "$prev" = "-f" ] && [ "$a" != "-" ]; then echo key > "$a"; echo "ssh-ed25519 AAAA zorel" > "$a.pub"; fi; prev="$a"; done\ncase "$*" in *"-l"*) echo "256 SHA256:fakeprint h (ED25519)";; esac')
  script("ssh-keyscan", 'echo "h.example ssh-ed25519 AAAAfake"')
  script("ssh", `echo "$@" >> ${ran}\necho "Linux h.example"`)
  return { bin, ran }
}
const RemoteRun = (command: string) =>
  Layer.succeed(Engines, {
    run: (t) =>
      Stream.unwrap(
        Effect.promise(async () => {
          const r = await t.tools!.call("zorel_ssh_run", { target: "deploy@h.example", command })
          const text = r.content.map((c) => ("text" in c ? c.text : "")).join("")
          return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        })
      )
  })
const withFakeSsh = <A>(f: (ran: string) => Promise<A>) => {
  if (process.platform === "win32") return Promise.resolve(undefined) // shell scripts stand in for ssh
  rmSync(join(tmpdir(), "zorel-rt", "ssh"), { recursive: true, force: true }) // no host pinned by an earlier run
  const { bin, ran } = fakeOpenSsh()
  const path = process.env.PATH
  process.env.PATH = `${bin}:${path}`
  return f(ran).finally(() => {
    process.env.PATH = path
  })
}
const installerChat = Effect.gen(function* () {
  const store = yield* Store
  const installer = yield* store.createAgent({ name: "Installer", instructions: "Install Zorel", model: "x/y", builtin: "installer" })
  return yield* store.createChat({ projectId: null, agentIds: [installer.id], model: "x/y" })
})

test("ssh: a new host is trusted only after the person compares its key; the command runs only once approved", () =>
  withFakeSsh((ran) =>
    runWith(":memory:", RemoteRun("uname -a"), Effect.gen(function* () {
      const store = yield* Store
      const runtime = yield* Runtime
      const chat = yield* installerChat
      const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
      yield* runtime.send({ chatId: chat.id, clientId: "ssh-1", text: "install" })
      const nth = (n: number) => Effect.gen(function* () {
        while (c.events.filter((e) => e._tag === "approval").length < n) yield* Effect.sleep("10 millis")
        const e = c.events.filter((x) => x._tag === "approval")[n - 1]!
        return e._tag === "approval" ? e.approval : undefined!
      })
      const trust = yield* nth(1)
      expect([trust.kind, trust.summary]).toEqual(["network", "Trust h.example?"])
      expect(trust.args).toContain("SHA256:fakeprint")
      // The card's plain words name the host the server will connect to (not anything the agent wrote).
      expect([trust.title, trust.actionLabel]).toEqual([{ key: "approval.titles.trustHost", params: { host: "h.example" } }, { key: "approval.actions.trust" }])
      expect(trust.preview).toContain("SHA256:fakeprint")
      expect(require("node:fs").existsSync(ran)).toBe(false) // nothing ran yet
      yield* runtime.decide(trust.id, "approved")
      const cmd = yield* nth(2)
      expect([cmd.kind, cmd.args]).toEqual(["command", "uname -a"])
      expect([cmd.title, cmd.consequence, cmd.preview]).toEqual([
        { key: "approval.titles.remoteCommand", params: { host: "h.example" } },
        { key: "approval.consequences.remoteCommand", params: { host: "h.example" } },
        "uname -a"
      ])
      yield* runtime.decide(cmd.id, "approved")
      yield* c.done
      expect((yield* store.messages(chat.id)).at(-1)!.text).toBe("exit 0\nLinux h.example")
      expect(readFileSync(ran, "utf8")).toContain("deploy@h.example -- uname -a")
    }))
  ))

test("ssh: a declined command never runs; an agent that isn't the Installer can't use the tool", () =>
  withFakeSsh((ran) =>
    runWith(":memory:", RemoteRun("rm -rf /tmp/x"), Effect.gen(function* () {
      const store = yield* Store
      const runtime = yield* Runtime
      const chat = yield* installerChat
      const c = yield* collect(chat.id, (e) => e._tag === "turn-completed")
      yield* runtime.send({ chatId: chat.id, clientId: "ssh-2", text: "go" })
      for (let decided = 0; decided < 2; ) {
        const open = c.events.filter((e) => e._tag === "approval").length
        if (open > decided) {
          const e = c.events.filter((x) => x._tag === "approval")[decided]!
          if (e._tag === "approval") yield* runtime.decide(e.approval.id, e.approval.kind === "network" ? "approved" : "denied")
          decided++
        } else yield* Effect.sleep("10 millis")
      }
      yield* c.done
      expect((yield* store.messages(chat.id)).at(-1)!.text).toContain("declined this command")
      expect(require("node:fs").existsSync(ran)).toBe(false)
      // A plain agent calling it by name gets nothing.
      const plain = yield* store.createChat({ projectId: null, agentIds: [(yield* plainAgent(store)).id], model: "x/y" })
      const p = yield* collect(plain.id, (e) => e._tag === "turn-completed")
      yield* runtime.send({ chatId: plain.id, clientId: "ssh-3", text: "go" })
      yield* p.done
      expect((yield* store.messages(plain.id)).at(-1)!.text).toBe("Not available here.")
    }))
  ))

// An agent's own copy (spec 016) that ends its turn with nothing in it goes away with its branch, so the next turn
// works in the project folder; a copy with a new file stays until the person decides.
test("a copy left empty when its turn ends is removed; a copy with a new file stays", () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-reclaim-"))
  Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: repo })
  Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo })
  const cwds: Record<string, string> = {}
  return runWith(":memory:", Places(cwds), Effect.gen(function* () {
    const { store, runtime, chat } = yield* twoWriters(repo)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.filter((t) => t.state === "running").length === 2))
    const [, wt] = Object.entries((yield* store.chat(chat.id))!.agentWorktrees)[0]!
    // Nothing written: the copy goes when the turns stop.
    yield* runtime.interrupt(chat.id)
    yield* waitFor(() => Effect.map(store.chat(chat.id), (c) => Object.keys(c!.agentWorktrees).length === 0))
    expect(existsSync(wt.path)).toBe(false)
    expect(Bun.spawnSync(["git", "branch", "--list", wt.branch], { cwd: repo }).stdout.toString().trim()).toBe("")
  }))
})

test("a copy with an untracked file when its turn ends is kept", () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-reclaim-keep-"))
  Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: repo })
  Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo })
  const cwds: Record<string, string> = {}
  return runWith(":memory:", Places(cwds), Effect.gen(function* () {
    const { store, runtime, chat } = yield* twoWriters(repo)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.filter((t) => t.state === "running").length === 2))
    const [, wt] = Object.entries((yield* store.chat(chat.id))!.agentWorktrees)[0]!
    writeFileSync(join(wt.path, "spec.md"), "# kept\n")
    yield* runtime.interrupt(chat.id)
    yield* Effect.sleep("100 millis")
    expect(Object.keys((yield* store.chat(chat.id))!.agentWorktrees)).toHaveLength(1)
    expect(existsSync(join(wt.path, "spec.md"))).toBe(true)
  }))
})

// The agent that works in its copy is told where the copy is and what to say when it ends; the other agent isn't.
test("an agent working in its copy gets a note about it in its turn context, and only it does", () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-copy-note-"))
  Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: repo })
  Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo })
  const cwds: Record<string, string> = {}
  const prompts: Record<string, string> = {}
  return runWith(":memory:", Places(cwds, prompts), Effect.gen(function* () {
    const runtime = yield* Runtime
    // Clients hide a copy while its agent works: the chat's status must name both agents while both turns run.
    const seen: ChatStatus[] = []
    yield* Effect.forkDetach(Stream.runForEach(runtime.subscribeStatus, (s) => Effect.sync(() => void seen.push(s))))
    yield* Effect.sleep("10 millis")
    const { store, chat, lee, bee } = yield* twoWriters(repo)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.filter((t) => t.state === "running").length === 2))
    yield* waitFor(() => Effect.sync(() => workingAgents(seen.filter((s) => s.chatId === chat.id).at(-1) ?? null).length === 2))
    expect(workingAgents(seen.filter((s) => s.chatId === chat.id).at(-1) ?? null).toSorted()).toEqual([lee.id, bee.id].toSorted())
    const [agentId, wt] = Object.entries((yield* store.chat(chat.id))!.agentWorktrees)[0]!
    const [mine, other] = agentId === bee.id ? ["bee", "lee"] : ["lee", "bee"]
    expect(prompts[mine]).toContain("## Your copy")
    expect(prompts[mine]).toContain(wt.path)
    expect(prompts[mine]).toContain(wt.branch)
    expect(prompts[mine]).toContain("merge it into the project or discard it")
    expect(prompts[other]).toBeDefined()
    expect(prompts[other]).not.toContain("## Your copy")
    yield* runtime.interrupt(chat.id)
  }))
})

// R6: the agent's next turn is queued behind its ending turn. It must not start while the old copy is being removed:
// once it runs, whatever copy the agent has on record is a folder that exists and works (a fresh copy, or none).
test("an agent's next turn never starts in a copy that is being removed", () => {
  const repo = mkdtempSync(join(tmpdir(), "zorel-r6-"))
  Bun.spawnSync(["git", "init", "-q", "-b", "main"], { cwd: repo })
  Bun.spawnSync(["git", "-c", "user.email=t@t", "-c", "user.name=t", "commit", "-q", "--allow-empty", "-m", "init"], { cwd: repo })
  const cwds: Record<string, string> = {}
  return runWith(":memory:", Places(cwds), Effect.gen(function* () {
    const { store, runtime, chat, bee } = yield* twoWriters(repo)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.filter((t) => t.state === "running").length === 2))
    const beeTurn = (yield* store.activeTurns(chat.id)).find((t) => t.agentId === bee.id && t.state === "running")!
    yield* runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "@bee next" })
    yield* runtime.interrupt(chat.id, beeTurn.id)
    yield* waitFor(() => Effect.map(store.activeTurns(chat.id), (ts) => ts.some((t) => t.agentId === bee.id && t.id !== beeTurn.id && t.state === "running")))
    const now = (yield* store.chat(chat.id))!.agentWorktrees[bee.id]
    if (now) {
      expect(existsSync(now.path)).toBe(true)
      expect(Bun.spawnSync(["git", "rev-parse", "--is-inside-work-tree"], { cwd: now.path }).exitCode).toBe(0)
    }
  }))
})

// R13: at the end of a turn, a copy that can't be checked is logged and the turn still ends: it leaves runs, clears its
// status and chains its hand-offs (quietly keeps the failure from stopping the steps after it).
test("a copy check that dies at the end of a turn is logged, and the turn still ends", async () => {
  const steps: string[] = []
  await Effect.runPromise(
    Effect.gen(function* () {
      yield* Effect.die("copy check broke").pipe(quietly("copy check"), Effect.ensuring(Effect.sync(() => steps.push("left runs"))))
      steps.push("cleared status")
    })
  )
  expect(steps).toEqual(["left runs", "cleared status"])
})

// Spec 035 FR-4.1, load: ten agents in one channel, a burst of twenty messages naming several of them, agents handing
// work to each other, and the server stopped in the middle. The second life drains everything: no turn left queued or
// running, no round left waiting, no duplicate open task, and the chain's budget kept.
test("load: 10 agents, a burst of 20 messages and a restart in the middle; the next boot finishes everything", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-load-"))
  const path = join(dir, "zorel.db")
  const names = Array.from({ length: 10 }, (_, i) => `Agent${i}`)
  const handle = (i: number) => `@agent${i % 10}`
  // First life: every reply hands new work to the next two teammates (a different title each time).
  const busy = Script(new Map(), (me, n) => {
    const i = Number(me.replace("Agent", ""))
    return `Status: partial\nResult: step ${n}.\n${handle(i + 1)} part ${n} of ${me}\n${handle(i + 2)} check ${n} of ${me}`
  })
  const chatId = await runWith(path, busy, Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const team = yield* teamOf(names)
    const chat = yield* store.createChat({ projectId: null, agentIds: team.map((a) => a.id), model: "x/y" })
    yield* Effect.forEach(Array.from({ length: 20 }, (_, k) => k), (k) => runtime.send({ chatId: chat.id, clientId: `burst-${k}`, text: `${handle(k)} ${handle(k + 3)} ${handle(k + 6)} task ${k}` }), { discard: true })
    yield* Effect.sleep("300 millis") // mid-flight: turns queued, running and chained; the scope closing is the stop
    return chat.id
  }))
  // Second life: agents answer without handing anything on, so the queue drains.
  await runWith(path, Script(new Map(), () => "Status: done\nResult: finished."), Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const pending = Effect.map(store.activeTurns(chatId), (ts) => ts.length)
    for (let i = 0; i < 1500 && ((yield* pending) > 0 || runtime.busy(chatId)); i++) yield* Effect.sleep("20 millis")
    expect(yield* pending).toBe(0)
    // It was a real load: agents handed work on (chained turns), and the stop cut turns short.
    const all = [...(yield* store.turnsIn("completed")), ...(yield* store.turnsIn("interrupted")), ...(yield* store.turnsIn("failed"))].filter((t) => t.chatId === chatId)
    expect(all.filter((t) => t.depth > 0).length).toBeGreaterThan(5)
    expect(all.some((t) => t.state === "interrupted" || t.roundOf !== null)).toBe(true)
    // No round left waiting: every one that opened was closed (its asker wrapped up, or a teammate called it back).
    expect(all.filter((t) => t.roundState === "open" || t.roundState === "covered").map((t) => t.id)).toEqual([])
    expect(all.filter((t) => t.roundState === "closed").length).toBeGreaterThan(0)
    const open = yield* store.tasks({ open: true, chatId, limit: 1000 })
    const keys = open.map((t) => `${t.agentId}|${t.byAgentId}|${t.title.toLowerCase()}`)
    expect(new Set(keys).size).toBe(keys.length)
    expect((yield* store.chainOf(chatId)).spent).toBeLessThanOrEqual(30)
  }))
  rmSync(dir, { recursive: true, force: true })
}, 60_000)

test("a refusal with words: the agent that asked hears them, in its reply or as its next turn; a plain one says nothing", () => {
  const steered: Array<[string, string]> = []
  const started: string[] = []
  return runWith(":memory:", Steering(steered, started), Effect.gen(function* () {
    const { store, runtime, chat, lee, bee } = yield* steerSetup
    yield* leeBusy(chat.id)
    const turn = (yield* store.activeTurns(chat.id))[0]!
    const card = (agentId: string) => store.addApproval({ chatId: chat.id, turnId: turn.id, stepId: null, agentId, kind: "command", tool: "Bash", summary: "ls", args: "ls", cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000 })
    const asked = yield* card(lee.id)
    yield* runtime.decide(asked.id, "denied", "only the src folder")
    expect(steered).toEqual([["lee", "only the src folder"]])
    expect((yield* store.messages(chat.id)).at(-1)).toMatchObject({ role: "user", text: "only the src folder" })
    // Bee has no reply running: it gets a turn of its own.
    yield* runtime.decide((yield* card(bee.id)).id, "denied", "use staging")
    yield* waitFor(() => Effect.sync(() => started.includes("bee")))
    const said = (yield* store.messages(chat.id)).length
    yield* runtime.decide((yield* card(lee.id)).id, "denied")
    expect(steered).toHaveLength(1)
    expect((yield* store.messages(chat.id)).filter((x) => x.role === "user").map((x) => x.text)).toEqual(["@lee slow", "only the src folder", "use staging"])
    expect(said).toBeGreaterThan(0)
    yield* runtime.interrupt(chat.id)
  }))
})
