// The events a connected client gets for a turn that goes on after a restart (spec 047, `resumed`) or after a dropped
// connection (spec 046, `continuing`). A real server and the RPC stream the web uses; the client subscribes before the
// turn runs, and the events are folded by the web's reducer. Fake engines only: no model is called.
import { expect, test } from "bun:test"
import { BunHttpServer } from "@effect/platform-bun"
import { Api } from "@zorel/contracts"
import { type ChatEvent, ZorelRpc } from "@zorel/contracts/events"
import { emptyChat, reduceChat } from "@zorel/contracts/chat-state"
import { SESSION_HEADER } from "@zorel/contracts/session"
import { Cause, Deferred, Effect, Fiber, Layer, Stream } from "effect"
import { FetchHttpClient, HttpRouter } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Accounts } from "#server/accounts/accounts"
import { Actor } from "#server/access/access"
import { Audit } from "#server/access/audit"
import { BrowserService } from "#server/browser/browser"
import { DataDir, DbPath } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { Engines, type EngineEvent } from "#server/engines"
import { AppLive, SESSION } from "#server/main"
import { freePort } from "#server/workspace/preview"
import { Pricing } from "#server/accounts/pricing"
import { Runtime } from "#server/runtime"
import { Secrets } from "#server/secrets"
import { serverReady } from "#server/fixtures/server-ready"
import { Tools } from "#server/connectors/tools"
import { Workspace } from "#server/workspace/workspace"
import { Connections } from "#server/connectors/connections"

const PRICES = { anthropic: { "claude-sonnet-5-5": { cost: { input: 2, output: 10, cache_read: 0.1 }, family: "claude-sonnet", release_date: "2026-09-28" } } }
const MODEL = "claude-cli/sonnet"
const USAGE = { type: "done", usage: { inputTokens: 1, outputTokens: 1 } } as const

// Plain engine: one reply through `run` (no native session).
const Reply = Layer.succeed(Engines, {
  run: () => Stream.make<EngineEvent[]>({ type: "text", delta: " and done" }, USAGE)
})

// Native-session engine whose turns follow a script: a "network" entry writes "half", then the stream drops; the
// next turn (a continuation) finishes the reply. Same shape as the 046 tests in runtime.test.ts.
const Dropping = (prompts: string[]) =>
  Layer.succeed(Engines, {
    run: () => Stream.make<EngineEvent[]>({ type: "error", message: "should use the session" }),
    hasSession: () => true,
    open: () => Effect.succeed({
      alive: () => true,
      close: Effect.void,
      turn: (input) => {
        prompts.push(input.prompt)
        if (prompts.length === 1) return Stream.make<EngineEvent[]>({ type: "text", delta: "half" }, { type: "error", message: "stream disconnected", failure: { reason: "network" } })
        return Stream.make<EngineEvent[]>({ type: "text", delta: " rest" }, USAGE)
      }
    })
  })

type Booted = { base: string; stop: () => Promise<void> }
// The real app on a file database, with the fake engine. The engine is the only thing swapped in.
const boot = async (dir: string, engines: Layer.Layer<Engines>): Promise<Booted> => {
  const dbPath = join(dir, "zorel.db")
  const port = freePort()
  const base = `http://localhost:${port}`
  const store = Store.layer(dbPath)
  const secrets = Layer.provideMerge(Secrets.memory(), store)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(engines, Tools.layer), secrets), DataDir.layer(dir), DbPath.layer(dbPath))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed(PRICES), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive().pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port })))
  let failed = "" // why the server stopped, if it did
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) => Effect.sync(() => { failed = Cause.pretty(c) }))))
  await serverReady(base, { paths: ["/api/models"], failed: () => (failed ? `the test server didn't start:\n${failed}` : "") })
  return { base, stop: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined) }
}

// The owner's session secret, sent as the desktop app sends it.
const withSession = (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init)
  req.headers.set(SESSION_HEADER, SESSION)
  return fetch(req)
}
const api = <A, E>(base: string, f: (c: HttpApiClient.ForApi<typeof Api>) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.flatMap(HttpApiClient.make(Api, { baseUrl: base }), f).pipe(Effect.provide(FetchHttpClient.layer), Effect.provideService(FetchHttpClient.Fetch, withSession)))

// The RPC socket the web uses, with the session header on it.
const rpcLayer = (base: string) =>
  RpcClient.layerProtocolSocket().pipe(
    Layer.provide(Socket.layerWebSocket(`${base.replace("http", "ws")}/rpc`)),
    // Bun's WebSocket takes headers as its options (as main.test.ts does for its own port).
    Layer.provide(Layer.succeed(Socket.WebSocketConstructor)((url) => new globalThis.WebSocket(url, { headers: { [SESSION_HEADER]: SESSION } } as unknown as string[]))),
    Layer.provide(RpcSerialization.layerJson)
  )
type Rpc = Effect.Success<ReturnType<typeof RpcClient.make<typeof ZorelRpc extends { requests: ReadonlyMap<string, infer R> } ? R : never>>>

// Subscribes like the web (the snapshot first, then live events), runs `act` once the snapshot is in, and returns every
// event until the turn ends and the stream has a moment to settle.
const streamWhile = (base: string, chatId: string, act: (c: Rpc) => Effect.Effect<unknown, unknown>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.flatMap(RpcClient.make(ZorelRpc), (client) =>
        Effect.gen(function* () {
          const c = client as Rpc
          const events: ChatEvent[] = []
          const ready = yield* Deferred.make<void>()
          const ended = yield* Deferred.make<void>()
          const fiber = yield* c.subscribeChat({ chatId }).pipe(
            Stream.runForEach((e) =>
              Effect.gen(function* () {
                events.push(e)
                if (e._tag === "snapshot") yield* Deferred.succeed(ready, undefined)
                if (e._tag === "turn-completed" || e._tag === "turn-failed") yield* Deferred.succeed(ended, undefined)
              })
            ),
            Effect.forkChild
          )
          yield* Deferred.await(ready)
          yield* act(c)
          yield* Deferred.await(ended).pipe(Effect.timeout("5 seconds"))
          yield* Effect.sleep("100 millis")
          yield* Fiber.interrupt(fiber)
          return events
        })
      ).pipe(Effect.provide(rpcLayer(base)))
    )
  )

// The turn's own events in order, consecutive text deltas merged: what a reader of the stream sees.
const turnShape = (events: ChatEvent[]) => {
  const tags = events.map((e) => e._tag).filter((t) => ["turn-started", "resumed", "continuing", "failover", "text", "turn-completed", "turn-failed"].includes(t))
  return tags.filter((t, i) => t !== tags[i - 1])
}
const countOf = (events: ChatEvent[], tag: ChatEvent["_tag"]) => events.filter((e) => e._tag === tag).length
// The reducer fold of the stream: the snapshot first, as the web starts.
const foldUpTo = (events: ChatEvent[], end = events.length) => events.slice(0, end).reduce((s, e) => reduceChat(s, e, () => 0), emptyChat)

// A turn cut off by a restart: a running row with partial text, as kill -9 leaves it. Paused, so the next boot leaves it
// queued and nothing runs until the test resumes the app (the way a person does, through /api/pause).
const seedCrashedTurn = async (dir: string) => {
  const dbPath = join(dir, "zorel.db")
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* Store
        const agent = yield* store.createAgent({ name: "Tester", instructions: "", model: MODEL })
        const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: MODEL })
        yield* store.addMessage({ chatId: chat.id, role: "user", agentId: null, text: "refactor the parser", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
        const turn = yield* store.enqueueTurn({ chatId: chat.id, agentId: null, model: MODEL, clientId: "client-resume", depth: 0 })
        yield* store.startTurn(turn.id)
        yield* store.savePartial(turn.id, "halfway")
        yield* store.setPreference("paused", "1")
        return { chatId: chat.id, turnId: turn.id }
      })
    ).pipe(Effect.provide(Store.layer(dbPath)))
  )
}

test("resumed (spec 047): a client subscribed before the restarted turn runs gets `resumed` once, between its start and its text", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-events-"))
  const { chatId, turnId } = await seedCrashedTurn(dir)
  const app = await boot(dir, Reply)
  try {
    const events = await streamWhile(app.base, chatId, () => Effect.promise(() => api(app.base, (c) => c.settings.pause({ payload: { paused: false } }))))
    expect(countOf(events, "resumed")).toBe(1)
    expect(turnShape(events)).toEqual(["turn-started", "resumed", "text", "turn-completed"])
    const resumed = events.find((e) => e._tag === "resumed")!
    expect(resumed).toMatchObject({ turnId })
    // The web's fold: at `resumed` the reply is live and the note shows; the finished turn keeps the note.
    const at = events.indexOf(resumed) + 1
    const live = foldUpTo(events, at)
    expect(live.lives.map((l) => l.turnId)).toEqual([turnId])
    expect(live.notes.map((n) => [n.kind, "turnId" in n && n.turnId])).toEqual([["resumed", turnId]])
    expect(foldUpTo(events).notes.map((n) => [n.kind, "turnId" in n && n.turnId])).toEqual([["resumed", turnId]])
    const done = events.find((e) => e._tag === "turn-completed")
    expect(done && "message" in done && done.message?.text).toBe("halfway and done")
  } finally {
    await app.stop()
  }
})

test("continuing (spec 046): a client subscribed before the send gets `continuing` once, between the two attempts' text", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-events-"))
  const prompts: string[] = []
  const app = await boot(dir, Dropping(prompts))
  try {
    const agent = await api(app.base, (c) => c.agents.create({ payload: { name: "Tester", instructions: "", model: MODEL } }))
    const chat = await api(app.base, (c) => c.chats.create({ payload: { projectId: null, agentIds: [agent.id], model: MODEL, modelPinned: true } }))
    const events = await streamWhile(app.base, chat.id, (c) => c.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" }))
    expect(prompts).toHaveLength(2) // the drop, then the one continuation
    expect(countOf(events, "continuing")).toBe(1)
    expect(turnShape(events)).toEqual(["turn-started", "text", "continuing", "text", "turn-completed"])
    const continuing = events.find((e) => e._tag === "continuing")!
    const { turnId } = continuing as Extract<ChatEvent, { _tag: "continuing" }>
    const live = foldUpTo(events, events.indexOf(continuing) + 1)
    expect(live.lives.map((l) => l.turnId)).toEqual([turnId])
    expect(live.notes.map((n) => [n.kind, "turnId" in n && n.turnId])).toEqual([["continuing", turnId]])
    expect(foldUpTo(events).notes.map((n) => [n.kind, "turnId" in n && n.turnId])).toEqual([["continuing", turnId]])
    const done = events.find((e) => e._tag === "turn-completed")
    expect(done && "message" in done && done.message?.text).toBe("half rest")
  } finally {
    await app.stop()
  }
})
