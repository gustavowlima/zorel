// End to end through the contract: real server (Bun) + typed client, with a fake engine that records turns
// and, when asked, calls tools through the MCP gateway URL — exactly like a CLI would.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { BunHttpServer } from "@effect/platform-bun"
import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js"
import { Server } from "@modelcontextprotocol/sdk/server/index.js"
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js"
import { Api, type Message } from "@zorel/contracts"
import { type Approval, type ChatEvent, type Notice, ZorelRpc } from "@zorel/contracts/events"
import { Cause, Context, Deferred, Effect, Exit, Fiber, Layer, Stream } from "effect"
import { FetchHttpClient, HttpRouter } from "effect/http"
import { HttpApiClient } from "effect/http-api"
import { RpcClient, RpcSerialization } from "effect/rpc"
import { Socket } from "effect/socket"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DataDir, DbPath } from "./storage/data-dir"
import { CONSOLIDATION_SYSTEM } from "./memory/context"
import { Store } from "./db"
import { Engines, type EngineEvent, type Turn } from "./engines"
import { AppLive, SESSION } from "./main"
import { SESSION_HEADER } from "@zorel/contracts/session"
import { snippet } from "./memory/context"
import { Accounts } from "./accounts/accounts"
import { Audit } from "./access/audit"
import { changes } from "./lib/changes"
import { BrowserService } from "./browser/browser"
import { Actor } from "./access/access"
import { Runtime } from "./runtime"
import { bwrapPath } from "./engines/bwrap"
import { SANDBOX_EXEC } from "./engines/seatbelt"
import { MEETING_ACCOUNT_KEY, MEETING_ACCOUNT_NEEDS_SIGN_IN } from "./meetings/account"
import { mcpEnvName, oauthKey, Secrets, type SecretStore } from "./secrets"
import { Tools } from "./connectors/tools"
import { freePort } from "./workspace/preview"
import { Pricing } from "./accounts/pricing"
import { Workspace } from "./workspace/workspace"
import { DRAFT_INTRO, IMPROVE_INTRO } from "./agents/agent-draft"
import { serverReady } from "./fixtures/server-ready"
import { serverZone } from "./routines/routine-runs"
import { personZone } from "./routines/time-profile"
import { loginOrigin } from "@zorel/contracts"
import { Connections } from "./connectors/connections"

// Zorel's own tools (the chat's browser, the team), always offered next to the MCP ones.
const zorelOwn = (n: string) => n.startsWith("browser_") || n.startsWith("zorel_")

// Prices for tests (USD per million tokens): no network.
const PRICES = { anthropic: { "claude-sonnet-5-5": { cost: { input: 2, output: 10, cache_read: 0.1 }, family: "claude-sonnet", release_date: "2026-09-28" } } }

// ---------- test MCP server ----------
const toolCalls: string[] = []
let manyTools = 0 // > 0: the server also lists this many filler tools (deferred tools)
const mcp = Bun.serve({
  port: 0,
  async fetch(req) {
    const server = new Server({ name: "docs", version: "1" }, { capabilities: { tools: {} } })
    const filler = new URL(req.url).searchParams.has("small") ? 0 : manyTools // `?small`: a small service beside the big one
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [
        { name: "search_docs", description: "Searches the docs", inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] } },
        { name: "delete_page", description: "Deletes a page", inputSchema: { type: "object", properties: { id: { type: "string" } } } },
        ...Array.from({ length: filler }, (_, i) => ({ name: `get_report_${i}`, description: `Gets report number ${i} of the quarterly finance dashboard, with every column described at length so the definitions weigh what real servers' do.`, inputSchema: { type: "object", properties: { period: { type: "string" } } } }))
      ]
    }))
    server.setRequestHandler(CallToolRequestSchema, async (r) => {
      toolCalls.push(r.params.name)
      return { content: [{ type: "text", text: `result of ${r.params.name}` }] }
    })
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
    await server.connect(transport)
    return transport.handleRequest(req)
  }
})

// ---------- fake engine ----------
const turns: Turn[] = []
const mentionNext = new Map<string, string>() // reply text per agent name, once (to test handoff)
const mentionAlways = new Map<string, string>() // ...every time (a ping-pong)
const replyOf = (me: string | undefined) => {
  if (!me) return undefined
  const always = mentionAlways.get(me)
  if (always) return always
  const once = mentionNext.get(me)
  mentionNext.delete(me)
  return once
}
let routeNext = "" // the router's answer (empty: the fake echoes, which names no one: the fallback)
let triageNext = '{"act": false, "why": "nothing to do"}' // the cheap check's answer for routines that look first (spec 012)
let manyMemories = 0 // > 0: the fake consolidation proposes this many user memories
let manyWord = "subject" // ...worded "Likes <word><letter>x"
let draftNext: string[] = [] // the agent drafter's replies, one per call (spec 042)

async function useTool(t: Turn, name: string, args: Record<string, unknown>) {
  const client = new Client({ name: "fake-cli", version: "1" })
  await client.connect(new StreamableHTTPClientTransport(new URL(t.tools!.url)))
  const listed = await client.listTools()
  const r = (await client.callTool({ name, arguments: args })) as any
  await client.close()
  return { listed: listed.tools.map((x) => x.name), text: r.content[0].text as string }
}

const FakeEngines = Layer.succeed(Engines, {
  run: (t) => {
    turns.push(t)
    if (t.system === CONSOLIDATION_SYSTEM && manyMemories)
      return Stream.make<EngineEvent[]>(
        { type: "text", delta: JSON.stringify({ summary: "S", memories: Array.from({ length: manyMemories }, (_, i) => ({ scope: "user", text: `Likes ${manyWord}${"abcdefghijklmnopqrstuvwxyz"[i]}x` /* grounded: no names or numbers the person didn't say */, evidence: [1] })) }) },
        { type: "done", usage: { inputTokens: 1, outputTokens: 1 } }
      )
    if (t.system === CONSOLIDATION_SYSTEM)
      return Stream.make(
        { type: "text" as const, delta: JSON.stringify({ summary: "They talked about deploying.", memories: [{ scope: "project", text: "Deploys go out on fridays", evidence: [1], entities: [{ name: "Deploy", type: "subject" }, { name: "Fridays", type: "concept" }], relations: [["Deploy", "happens on", "Fridays"]] }, { scope: "team", text: "out of scope", evidence: [1] }], skills: [{ scope: "project", title: "Publish the site", text: "1. bun run build\n2. vercel deploy" }] }) },
        { type: "done" as const, usage: { inputTokens: 1, outputTokens: 1 } }
      )
    const last = t.messages.at(-1)!.text
    if (last.startsWith("A routine watches for events")) return Stream.make<EngineEvent[]>({ type: "text", delta: triageNext }, { type: "done", usage: { inputTokens: 40, outputTokens: 5 } })
    if (last.startsWith(DRAFT_INTRO) || last.startsWith(IMPROVE_INTRO)) return Stream.make<EngineEvent[]>({ type: "text", delta: draftNext.shift() ?? "no json" }, { type: "done", usage: { inputTokens: 5, outputTokens: 5 } })
    if (routeNext && last.startsWith("You route a message")) return Stream.make<EngineEvent[]>({ type: "text", delta: routeNext }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
    const me = /## You are (.+)\n/.exec(t.system)?.[1]
    const call = /^tool:(\S+)(?:\s+(\{[\s\S]*\}))?/m.exec(last) // any line: a routine's prompt comes after its title
    const tool = call?.[1]
    if (tool)
      return Stream.fromEffect(Effect.promise(() => useTool(t, tool, call?.[2] ? JSON.parse(call[2]) : { q: "deploy" }))).pipe(
        Stream.flatMap((r) => Stream.make<EngineEvent[]>({ type: "text", delta: `${r.listed.filter((n) => !zorelOwn(n)).join(",")} => ${r.text}` }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } }))
      )
    return Stream.make<EngineEvent[]>({ type: "text", delta: replyOf(me) || `echo: ${last}` }, { type: "done", usage: { inputTokens: 10, outputTokens: 3 } })
  }
})

// ---------- server ----------
const port = freePort()
const base = `http://localhost:${port}`
let stop: () => Promise<void>

// The owner's UI sends the session secret on every request (the desktop app as a header): so do these clients.
// rawFetch is a client without it.
const rawFetch = globalThis.fetch
globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init)
  if (new URL(req.url).port === String(port) && !req.headers.has(SESSION_HEADER)) req.headers.set(SESSION_HEADER, SESSION)
  return rawFetch(req)
}, rawFetch)
const RawWebSocket = globalThis.WebSocket
// Bun's second argument is the protocols or an options object ({ headers }). Both pass through as given; the owner's
// session header is added only for this server's port, as for fetch above (other clients' sockets keep their own headers).
type SocketOptions = { headers?: Record<string, string>; protocols?: string | string[] }
globalThis.WebSocket = class extends RawWebSocket {
  constructor(url: string | URL, options?: string | string[] | SocketOptions) {
    const given: SocketOptions = typeof options === "string" || Array.isArray(options) ? { protocols: options } : (options ?? {})
    const headers = new URL(String(url)).port === String(port) ? { ...given.headers, [SESSION_HEADER]: SESSION } : given.headers
    super(url, { ...given, ...(headers ? { headers } : {}) } as unknown as string[])
  }
} as typeof WebSocket

beforeAll(async () => {
  const store = Store.layer(":memory:").pipe(Layer.tap((c) => Effect.sync(() => { db = Context.get(c, Store) })))
  const secrets = Layer.provideMerge(Secrets.memory().pipe(Layer.tap((c) => Effect.sync(() => { vault = Context.get(c, Secrets) }))), store)
  const core = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(FakeEngines, Tools.layer), secrets), DataDir.layer(join(tmpdir(), "zorel-test")), DbPath.layer(":memory:"))
  const services = Layer.mergeAll(Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed(PRICES), Audit.layer, Connections.layer, BrowserService.layer), core)), Actor.local)
  const server = AppLive().pipe(HttpRouter.serve, Layer.provide(services), Layer.provide(BunHttpServer.layer({ port })))
  let failed = "" // why the server stopped, if it did: otherwise every test only says "Transport error"
  const fiber = Effect.runFork(Layer.launch(server).pipe(Effect.tapCause((c) =>
      Effect.sync(() => {
        failed = Cause.pretty(c)
      })
    )))
  stop = () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => void mcp.stop(true))
  // waits for the server (up to 15 s: a cold CI runner is slow) and for its routes, not only the listener
  await serverReady(base, { paths: ["/api/models"], failed: () => (failed ? `the test server didn't start:\n${failed}` : "") })
  // Every chat needs an agent (spec 015): the tests that don't care who answers use this global one.
  PLAIN = (await api((c) => c.agents.create({ payload: { name: "Tester", instructions: "", model: "claude-cli/sonnet" } }))).id
}, 20_000)
let PLAIN = ""
// A connector is no access until granted: the plain agent gets this one (read and write).
const grant = async <S extends { id: string }>(s: S): Promise<S> => {
  const a = (await api((c) => c.agents.list())).find((x) => x.id === PLAIN)!
  await api((c) => c.agents.update({ params: { id: PLAIN }, payload: { permissions: { ...a.permissions, grants: { ...a.permissions.grants, [s.id]: "write" } } } }))
  return s
}
let db: Context.Service.Shape<typeof Store> // the server's own store, for what no route sets
let vault: SecretStore // the server's own, to sign a connector in without a browser
// An agent put in a project's crew (spec 041: agents act only where they were added); null: in no place yet.
const agentIn = async (projectId: string | null, payload: Parameters<HttpApiClient.ForApi<typeof Api>["agents"]["create"]>[0]["payload"]) => {
  const a = await api((c) => c.agents.create({ payload }))
  if (projectId) {
    const p = (await api((c) => c.projects.list())).find((x) => x.id === projectId)!
    await api((c) => c.projects.update({ params: { id: projectId }, payload: { agentIds: [...p.agentIds, a.id] } }))
  }
  return a
}
// Puts agents in a project's crew (spec 041), keeping who is there.
const crew = async (projectId: string, ...ids: string[]) => {
  const p = (await api((c) => c.projects.list())).find((x) => x.id === projectId)!
  await api((c) => c.projects.update({ params: { id: projectId }, payload: { agentIds: [...new Set([...p.agentIds, ...ids])] } }))
}
afterAll(() => stop())

const api = <A, E>(f: (c: HttpApiClient.ForApi<typeof Api>) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.flatMap(HttpApiClient.make(Api, { baseUrl: base }), f).pipe(Effect.provide(FetchHttpClient.layer), Effect.provideService(FetchHttpClient.Fetch, globalThis.fetch)))

// Real RPC client (WebSocket at /rpc), as the web uses it.
const rpcLayer = () =>
  RpcClient.layerProtocolSocket().pipe(
    Layer.provide(Socket.layerWebSocket(`ws://localhost:${port}/rpc`)),
    Layer.provide(Socket.layerWebSocketConstructorGlobal),
    Layer.provide(RpcSerialization.layerJson)
  )
type Rpc = Effect.Success<ReturnType<typeof RpcClient.make<typeof ZorelRpc extends { requests: ReadonlyMap<string, infer R> } ? R : never>>>
const rpc = <A, E>(f: (c: Rpc) => Effect.Effect<A, E>) =>
  Effect.runPromise(Effect.scoped(Effect.flatMap(RpcClient.make(ZorelRpc), (c) => f(c as Rpc))).pipe(Effect.provide(rpcLayer())))

// Subscribes to the chat, sends and waits for the chat to go idle again. `onApproval` decides requests while the turn waits.
async function send(chatId: string, body: { text: string; model?: string; attachmentIds?: string[]; timeZone?: string }, onApproval?: (a: Approval) => boolean | "always" | Promise<boolean | "always">) {
  return rpc((c) =>
    Effect.gen(function* () {
      const events: ChatEvent[] = []
      let openWhileWaiting: ReadonlyArray<Approval> = [] // what "Pending" lists while the turn waits
      const ready = yield* Deferred.make<void>()
      const idle = yield* Deferred.make<void>()
      let ended = 0
      const fiber = yield* c.subscribeChat({ chatId }).pipe(
        Stream.runForEach((e) =>
          Effect.gen(function* () {
            if (e._tag === "snapshot") return yield* Deferred.succeed(ready, undefined)
            events.push(e)
            if (e._tag === "approval") openWhileWaiting = yield* c.approvals()
            if (e._tag === "approval" && onApproval) {
              const o = yield* Effect.promise(async () => onApproval(e.approval)) // a decider may wait (a test changes the state meanwhile)
              yield* c.decide({ approvalId: e.approval.id, outcome: o === "always" ? "always" : o ? "approved" : "denied" })
            }
            if (e._tag === "turn-completed" || e._tag === "turn-failed" || e._tag === "interrupted") ended++
            if (e._tag === "status" && (e.status.state === "idle" || e.status.state === "failed") && ended) yield* Deferred.succeed(idle, undefined) // the chat at rest
          })
        ),
        Effect.forkChild
      )
      yield* Deferred.await(ready)
      yield* c.send({ chatId, clientId: crypto.randomUUID(), ...body })
      yield* Deferred.await(idle).pipe(Effect.timeout("20 seconds")) // a first browser start on a cold machine takes more than 5
      yield* Fiber.interrupt(fiber)
      return { events, openWhileWaiting }
    })
  )
}
const dones = (events: ChatEvent[]): Message[] => events.flatMap((e) => ((e._tag === "turn-completed" || e._tag === "turn-failed") && e.message ? [e.message] : []))

test("project → agent → chat: streaming, layered context, model switch, consolidation with memories and skills", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Site", brief: "Astro landing page." } }))
  const agent = await agentIn(project.id, { name: "Dev", instructions: "Writes lean code.", model: "claude-cli/sonnet" })
  await api((c) => c.memories.create({ payload: { scope: "user", kind: "fact", title: "", text: "Prefers short answers" } }))
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [agent.id], model: "claude-cli/sonnet" } }))

  const first = await send(chat.id, { text: "hi" })
  expect(first.events.map((e) => e._tag)).toEqual(["message", "queued", "turn-started", "status", "text", "turn-completed", "status"])
  expect(dones(first.events)[0]).toMatchObject({ role: "assistant", agentId: agent.id, text: "echo: hi", model: "claude-cli/sonnet", inputTokens: 10 })
  const t1 = turns.at(-1)!
  for (const s of ["Astro landing page.", "Writes lean code.", "Prefers short answers"]) expect(t1.system).toContain(s)
  expect(t1.tools?.defs.map((d) => d.name).every(zorelOwn)).toBe(true) // no MCP server: only Zorel's own (browser, team)

  await send(chat.id, { text: "and now?", model: "anthropic/claude-sonnet-5-5" })
  expect(turns.at(-1)!.model).toBe("anthropic/claude-sonnet-5-5")
  expect(turns.at(-1)!.messages.map((m) => m.text)).toEqual(["hi", "echo: hi", "and now?"])

  const compacted = await api((c) => c.chats.consolidate({ params: { id: chat.id } }))
  expect(compacted.summary).toBe("They talked about deploying.")
  // Kept at once (the chat shows them with Undo): nothing waits.
  const learned = (await api((c) => c.memories.list())).filter((m) => m.chatId === chat.id)
  expect(learned.map((m) => [m.kind, m.scope, m.title || m.text, m.state]).sort()).toEqual([
    ["fact", `project:${project.id}`, "Deploys go out on fridays", "active"],
    ["skill", `project:${project.id}`, "Publish the site", "active"]
  ])
  // The fact is on the project's map: its point, what it's about and how those relate.
  const map = await api((c) => c.memories.map({ query: { scope: `project:${project.id}` } }))
  const named = (id: string) => map.points.find((p) => p.id === id)?.name
  expect(map.points.map((p) => [p.name, p.type, p.pending]).sort()).toEqual([["Deploy", "subject", 0], ["Fridays", "concept", 0], ["Site", "project", 0]])
  expect(map.links.map((l) => [named(l.a), l.rel, named(l.b)])).toContainEqual(["Deploy", "happens on", "Fridays"])
  const bad = (f: () => Promise<unknown>) => f().then(() => "ok", (e: { _tag?: string }) => e._tag)
  const [deploy, fridays] = ["Deploy", "Fridays"].map((n) => map.points.find((p) => p.name === n)!.id) as [string, string]
  expect(await bad(() => api((c) => c.memories.connect({ payload: { a: deploy, b: fridays } })))).toBe("BadRequest") // same map
  expect(await bad(() => api((c) => c.memories.connect({ payload: { a: deploy, b: "nothing" } })))).toBe("NotFound")

  await send(chat.id, { text: "como publico?" })
  expect(turns.at(-1)!.system).toContain("They talked about deploying.")
  expect(turns.at(-1)!.messages.map((m) => m.text)).toEqual(["como publico?"])

  await send(chat.id, { text: "and to publish the site?" })
  const sys = turns.at(-1)!.system
  expect(sys).toContain("Deploys go out on fridays")
  expect(sys).toContain("- Publish the site") // listed
  expect(sys).not.toContain("vercel deploy") // a related message only lists it: the steps are read on demand
  await send(chat.id, { text: "do it with $publish-the-site" })
  expect(turns.at(-1)!.system).toContain("vercel deploy") // named with $handle: full step-by-step
  expect((await api((c) => c.chats.list())).find((c) => c.id === chat.id)!.title).toBe("hi")

  // Usage: this chat's finished turns, summed per model.
  const usage = (await api((c) => c.settings.usage({ query: {} }))).filter((u) => u.projectId === project.id)
  const byModel = Object.fromEntries(usage.map((u) => [u.model, [u.turns, u.agentId, u.inputTokens > 0]]))
  expect(byModel).toEqual({ "claude-cli/sonnet": [1, agent.id, true], "anthropic/claude-sonnet-5-5": [4, agent.id, true] }) // the switch sticks to the chat
  // Cost: priced from the catalog; the subscription row is the API equivalent (claude-cli/sonnet → newest Sonnet).
  const billed = Object.fromEntries(usage.map((u) => [u.model, [u.billing, (u.cost ?? 0) > 0]]))
  expect(billed).toEqual({ "claude-cli/sonnet": ["subscription", true], "anthropic/claude-sonnet-5-5": ["api", true] })
  // A day is the reader's: ten hours ahead or behind, the rows sit on that calendar's date.
  for (const offset of [-600, 600]) {
    const days = (await api((c) => c.settings.usage({ query: { offset } }))).filter((u) => u.projectId === project.id).map((u) => u.day)
    expect(new Set(days)).toEqual(new Set([Math.floor((Date.now() + offset * 60_000) / 86_400_000) * 86_400_000]))
  }
  const top = await api((c) => c.settings.topTurns({ query: { since: 0 } }))
  expect(top[0]!.cost).toBeGreaterThan(0)
  expect(top.every((t, i) => i === 0 || t.cost <= top[i - 1]!.cost)).toBe(true)
})

test("channel: an @mention picks who answers; an agent hands off by mentioning another; the handoff limit", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Channel", brief: "" } }))
  const mk = (name: string, model: string) => agentIn(project.id, { name, instructions: `I am ${name}.`, model })
  const [lia, leo, nico] = [await mk("Lia", "claude-cli/haiku"), await mk("Leo", "codex-cli/default"), await mk("Nico", "ollama/llama3")]
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [lia.id, leo.id, nico.id], model: "claude-cli/sonnet" } }))

  // no mention: leader (Lia) with her own model (the chat isn't pinned to one: each agent answers with its own)
  let r = await send(chat.id, { text: "good morning" })
  expect(dones(r.events).map((m) => [m.agentId, m.model])).toEqual([[lia.id, "claude-cli/haiku"]])
  expect(turns.at(-1)!.system).toContain("@leo (Leo)")

  // direct mention: Leo with his model; Leo hands off to @nico, who sees Leo's line with his name; once Nico
  // answers, Leo gets the wrap-up turn (his reply there names no one)
  mentionAlways.set("Nico", "Looking into it.") // names no one: the fake would otherwise echo Leo's @nico back
  mentionNext.set("Leo", "found the bug, @nico can you review?")
  r = await send(chat.id, { text: "@leo look into the error" })
  expect(dones(r.events).map((m) => [m.agentId, m.model])).toEqual([[leo.id, "codex-cli/default"], [nico.id, "ollama/llama3"], [leo.id, "codex-cli/default"]])
  expect(turns.at(-2)!.messages.at(-1)).toMatchObject({ role: "user", text: "[Leo · teammate]\nfound the bug, @nico can you review?" })
  expect(turns.at(-1)!.messages.at(-1)!.text).toStartWith("[Nico · teammate]")

  // Spec 035 and 066: Nico's trace is all the team did for the request: Leo's turn that asked, Nico's answer in it, and
  // Leo going on with it, with each turn's model calls; two parts, Nico's under Leo's.
  const nicoTurn = dones(r.events)[1]!.turnId!
  const trace = await api((c) => c.chats.trace({ params: { id: nicoTurn } }))
  expect(trace.turns.map((t) => [t.agentId, t.askedBy === null ? "asker" : "asked"])).toEqual([[leo.id, "asker"], [nico.id, "asked"], [leo.id, "asker"]])
  expect(trace.parts!.map((p) => [p.agentId, p.state, p.turnIds.length, p.parentId === null])).toEqual([[leo.id, "done", 2, true], [nico.id, "done", 1, false]])
  expect(trace.parts!.reduce((n, p) => n + p.cost, 0)).toBeCloseTo(trace.cost)
  expect(trace.modelCalls).toBe(trace.turns.reduce((n, t) => n + t.calls.length, 0))
  expect(trace.durationMs).toBeGreaterThanOrEqual(0)
  // The answer in the round names the asker's turn, so clients put the round's replies together.
  expect(dones(r.events).map((m) => m.roundOf ?? null)).toEqual([null, dones(r.events)[0]!.turnId, null])

  // ping-pong: each one asks the other again with the same words. The first ask closes as done, so asking it again is a
  // repeat of closed work: the chain stops there, and the chat says why.
  mentionAlways.set("Nico", "@leo again")
  mentionAlways.set("Leo", "@nico again")
  r = await send(chat.id, { text: "@leo go" })
  expect(r.events.flatMap((e) => (e._tag === "handoff" && e.via === "limit" ? [e.stop] : []))).toEqual(["repeat"])
  expect(dones(r.events).map((m) => m.agentId)).toEqual([leo.id, nico.id, leo.id]) // Leo asks, Nico asks back, Leo's ask repeats
  mentionAlways.clear()
  mentionNext.clear()
})

test("teams: handles are unique with agents, members stay in reach, @team routes to one member, deleting keeps the agents", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Teams", brief: "" } }))
  const mk = (name: string, title: string, projectId: string | null = project.id) => agentIn(projectId, { name, title, instructions: `I am ${name}.`, model: "claude-cli/haiku" })
  const [ana, ted, lead] = [await mk("Ana", "UI design"), await mk("Ted", "Writes tests"), await mk("Boss", "Lead")]
  const err = (p: Promise<unknown>) => p.then(() => undefined, (e: { _tag?: string }) => e._tag)

  const team = await api((c) => c.agents.createTeam({ payload: { projectId: project.id, name: "Front End", agentIds: [ana.id, ted.id] } }))
  expect(team).toMatchObject({ handle: "front-end", agentIds: [ana.id, ted.id] })
  expect(await err(api((c) => c.agents.createTeam({ payload: { projectId: project.id, name: "Ana", agentIds: [] } })))).toBe("TeamHandleTaken")
  expect(await err(api((c) => c.agents.update({ params: { id: lead.id }, payload: { name: "Front End" } })))).toBe("TeamHandleTaken")
  // Joining a team from the agent's side: last in line.
  await api((c) => c.agents.update({ params: { id: lead.id }, payload: { teamIds: [team.id] } }))
  expect((await api((c) => c.agents.teams())).find((t) => t.id === team.id)!.agentIds).toEqual([ana.id, ted.id, lead.id])
  await api((c) => c.agents.updateTeam({ params: { id: team.id }, payload: { agentIds: [ana.id, ted.id] } }))

  // @team: one routed turn; the router's pick answers, and the chat says which team it routed for.
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [lead.id, ana.id, ted.id], model: "claude-cli/sonnet" } }))
  routeNext = '{"handle": "ted", "reason": "tests"}'
  let r = await send(chat.id, { text: "@front-end write tests for the header" })
  expect(dones(r.events).map((m) => m.agentId)).toEqual([ted.id])
  expect(r.events.some((e) => e._tag === "handoff" && e.via === "route" && e.reason === "Front End · tests")).toBe(true)
  // An answer naming someone outside the team (or unreadable) falls back to the team's first member.
  routeNext = '{"handle": "boss", "reason": "x"}'
  r = await send(chat.id, { text: "@front-end hi" })
  expect(dones(r.events).map((m) => m.agentId)).toEqual([ana.id])
  routeNext = ""
  // In backticks it calls no one: the lead answers.
  r = await send(chat.id, { text: "what does `@front-end` mean?" })
  expect(dones(r.events).map((m) => m.agentId)).toEqual([lead.id])

  await api((c) => c.agents.removeTeam({ params: { id: team.id } }))
  expect((await api((c) => c.agents.list())).filter((a) => [ana.id, ted.id].includes(a.id))).toHaveLength(2)
  expect((await api((c) => c.agents.teams())).some((t) => t.id === team.id)).toBe(false)
  // Deleting an agent drops it from its teams.
  const crew = await api((c) => c.agents.createTeam({ payload: { projectId: project.id, name: "Crew", agentIds: [ana.id, ted.id] } }))
  await api((c) => c.agents.remove({ params: { id: ted.id } }))
  expect((await api((c) => c.agents.teams())).find((t) => t.id === crew.id)!.agentIds).toEqual([ana.id])
})

test("MCP tools: read mode hides writes; approve mode asks and respects the decision", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Docs", brief: "" } }))
  const server = await api((c) => c.tools.create({ payload: { projectId: project.id, name: "docs", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: { Authorization: "Bearer x" }, mode: "read" } }))
  expect(server.envKeys).toEqual(["Authorization"])
  const inspected = await api((c) => c.tools.inspect({ params: { id: server.id } }))
  expect(inspected).toEqual({ tools: [{ name: "search_docs", description: "Searches the docs", cls: "read" }, { name: "delete_page", description: "Deletes a page", cls: "sensitive" }], error: null })

  // A new connector is read-only for agents (spec 015 era default): this one is given write to test the server's modes.
  const writer = await agentIn(project.id, { name: "Writer", instructions: "", model: "claude-cli/sonnet", permissions: { web: false, browser: false, grants: { [server.id]: "write" }, always: [] } })
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [writer.id], model: "claude-cli/sonnet" } }))
  let r = await send(chat.id, { text: "tool:docs__search_docs" })
  let msg = dones(r.events)[0]!
  expect(msg.text).toBe("docs__search_docs => result of search_docs") // only the read one listed
  expect(msg.steps.filter((s) => s.tool !== "reply")).toEqual([{ tool: "docs__search_docs", args: '{"q":"deploy"}', status: "ok", result: "result of search_docs", at: 0 }]) // the reply's own time closes the list; the tool ran before any words (at 0)

  await api((c) => c.tools.update({ params: { id: server.id }, payload: { mode: "approve" } }))
  r = await send(chat.id, { text: "tool:docs__delete_page" }, () => false)
  msg = dones(r.events)[0]!
  expect(r.events.some((e) => e._tag === "approval" && e.approval.tool === "docs__delete_page")).toBe(true)
  expect(r.events.some((e) => e._tag === "approval-resolved" && e.outcome === "denied")).toBe(true)
  expect(r.openWhileWaiting.map((a) => [a.chatId, a.tool])).toEqual([[chat.id, "docs__delete_page"]])
  expect(await rpc((c) => c.approvals())).toEqual([]) // decided: gone from "Pending"
  expect(msg.text).toContain("The user declined")
  expect(msg.steps.find((s) => s.tool === "docs__delete_page")!.status).toBe("refused")
  expect(toolCalls).toEqual(["search_docs"]) // denied one never reached the server

  r = await send(chat.id, { text: "tool:docs__delete_page" }, () => true)
  expect(dones(r.events)[0]!.text).toContain("result of delete_page")
  expect(toolCalls).toEqual(["search_docs", "delete_page"])

  // chat outside the project doesn't see the server
  const other = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  await send(other.id, { text: "hi" })
  expect(turns.at(-1)!.tools?.defs.map((d) => d.name).every(zorelOwn)).toBe(true)
})

test("connector edit: every setting changes, oauth needs an address, a new address reconnects, secrets stay out of the audit", async () => {
  const server = await api((c) => c.tools.create({ payload: { projectId: null, name: "edit-me", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: { Authorization: "Bearer edit-secret" }, mode: "read" } }))
  expect((await api((c) => c.tools.inspect({ params: { id: server.id } }))).error).toBeNull() // connected: a client is open on the address

  const renamed = await api((c) => c.tools.update({ params: { id: server.id }, payload: { name: "Renamed" } }))
  expect(renamed).toMatchObject({ name: "Renamed", url: server.url, auth: "none", envKeys: ["Authorization"] }) // the list shows the names, never the values

  // The result is checked: switching to OAuth is fine while the address stays, clearing the address then is refused.
  await api((c) => c.tools.update({ params: { id: server.id }, payload: { auth: "oauth" } }))
  expect(await api((c) => c.tools.update({ params: { id: server.id }, payload: { url: "" } })).catch((e: { _tag?: string }) => e._tag)).toBe("BadRequest")
  expect(await api((c) => c.tools.update({ params: { id: server.id }, payload: { auth: "none", url: "" } })).then((s) => s.auth)).toBe("none") // leaving OAuth with the address cleared is fine

  // A new address: the open client is closed, so the next call goes to the new address (here one nothing listens on).
  const moved = await api((c) => c.tools.update({ params: { id: server.id }, payload: { url: "http://127.0.0.1:9/mcp", auth: "oauth", command: "", args: [] } }))
  expect(moved).toMatchObject({ url: "http://127.0.0.1:9/mcp", auth: "oauth" })
  const after = await api((c) => c.tools.inspect({ params: { id: server.id } }))
  expect(after.tools).toEqual([])
  expect(after.error).not.toBeNull()

  // New secrets replace the set; the audit names the fields that changed and never the values.
  await api((c) => c.tools.update({ params: { id: server.id }, payload: { env: { Authorization: "Bearer rotated-secret" } } }))
  const log = (await api((c) => c.settings.audit({ query: {} }))).entries.filter((e) => e.action === "mcp_server.updated" && e.target.id === server.id)
  const fields = log.flatMap((e) => e.changes.map((c) => c.field))
  expect(fields).toEqual(expect.arrayContaining(["name", "auth", "url"]))
  expect(fields).not.toContain("envKeys") // the same names with a new value: nothing a person can see changed
  expect(JSON.stringify(log)).not.toContain("rotated-secret")
  expect(JSON.stringify(log)).not.toContain("edit-secret")
  expect((await api((c) => c.tools.list())).find((s) => s.id === server.id)!.envKeys).toEqual(["Authorization"])
})

test("a connector's keys stay with the address they were given for: a new one gets none, and the audit keeps no address whole", async () => {
  const made = await api((c) => c.tools.create({ payload: { projectId: null, name: "keyed", command: "", args: [], url: "https://one.test/mcp?token=in-the-address", env: { KEY: "first" }, mode: "read" } }))
  const [mine, hers] = [mcpEnvName(made.id), mcpEnvName(made.id, "bia")]
  const put = (payload: object) => api((c) => c.tools.update({ params: { id: made.id }, payload }))
  await Effect.runPromise(vault.set(hers, JSON.stringify({ KEY: "hers" })))
  await put({ name: "Keyed", url: made.url }) // a rename: the same place
  expect([vault.get(mine), vault.get(hers)]).toEqual([JSON.stringify({ KEY: "first" }), JSON.stringify({ KEY: "hers" })])
  await put({ url: "https://two.test/mcp?token=in-the-second", env: { KEY: "" } }) // "keep" does not carry a key to another address
  expect([vault.get(mine) || undefined, vault.get(hers) || undefined]).toEqual([undefined, undefined])
  expect((await put({ url: "https://three.test/mcp", env: { KEY: "third" } })).envKeys).toEqual(["KEY"])
  expect(vault.get(mine)).toBe(JSON.stringify({ KEY: "third" }))
  await put({ url: "", command: "tool", args: ["--token", "in-the-arguments"] }) // a program and its arguments are a place too
  expect(vault.get(mine) || undefined).toBeUndefined()
  const log = JSON.stringify((await api((c) => c.settings.audit({ query: {} }))).entries.filter((e) => e.target.id === made.id))
  expect(log).toContain("two.test")
  for (const secret of ["in-the-address", "in-the-second", "in-the-arguments", "third"]) expect(log).not.toContain(secret)
  await api((c) => c.tools.remove({ params: { id: made.id } }))
})

test("a connector's new address, its removal and its project's removal forget everyone's sign-in on it", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Sign-ins", brief: "" } }))
  const add = () => api((c) => c.tools.create({ payload: { projectId: project.id, name: "shared", command: "", args: [], url: "http://127.0.0.1:9/mcp", env: { KEY: "v" }, mode: "read", auth: "oauth" } }))
  const ways = {
    "new address": (id: string) => api((c) => c.tools.update({ params: { id }, payload: { url: "http://127.0.0.1:10/mcp" } })),
    removed: (id: string) => api((c) => c.tools.remove({ params: { id } })),
    "project removed": () => api((c) => c.projects.remove({ params: { id: project.id } }))
  }
  for (const [way, act] of Object.entries(ways)) {
    const { id } = await add()
    const keys = [oauthKey(id, "local"), oauthKey(id, "someone-else")]
    for (const k of keys) await Effect.runPromise(vault.set(k, "{}"))
    await act(id)
    expect([way, ...keys.map((k) => vault.get(k))]).toEqual([way, undefined, undefined])
    if (way !== "new address") expect([way, vault.get(mcpEnvName(id))]).toEqual([way, undefined])
  }
})

test("API keys: saved through the interface, never returned; unknown name 404", async () => {
  await api((c) => c.settings.setKey({ params: { name: "OPENROUTER_API_KEY" }, payload: { value: "sk-or-123" } }))
  const keys = await api((c) => c.settings.keys())
  expect(keys.find((k) => k.name === "OPENROUTER_API_KEY")).toEqual({ name: "OPENROUTER_API_KEY", set: true, fromEnv: false })
  expect(JSON.stringify(keys)).not.toContain("sk-or-123")
  expect((await api((c) => c.settings.models())).find((m) => m.provider === "openrouter")!.available).toBe(true)
  const res = await fetch(`${base}/api/keys/PATH`, { method: "PUT", headers: { "content-type": "application/json" }, body: '{"value":"x"}' })
  expect(res.status).toBe(404)
})

test("errors at the boundary: invalid input 400, missing chat 404, another project's agent 404", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "ollama/llama3" } }))
  const sendExit = (chatId: string, text: string, model?: string) =>
    rpc((c) => Effect.exit(c.send({ chatId, clientId: crypto.randomUUID(), text, ...(model && { model }) } as never)))
  expect(Exit.isFailure(await sendExit(chat.id, "   "))).toBe(true) // empty text: rejected by the schema
  expect(Exit.isFailure(await sendExit(chat.id, "hi", "no-slash"))).toBe(true)
  const missing = await sendExit("does-not-exist", "hi")
  expect(JSON.stringify(missing)).toContain("ChatNotFound")

  const other = await api((c) => c.projects.create({ payload: { name: "Other", brief: "" } }))
  // Spec 041: a project's chat holds only its crew; the same agent joins once it is added there.
  const outside = await agentIn(null, { name: "X", instructions: "", model: "ollama/llama3" })
  const body = JSON.stringify({ projectId: other.id, agentIds: [outside.id], model: "ollama/llama3" })
  const create = () => fetch(`${base}/api/chats`, { method: "POST", headers: { "content-type": "application/json" }, body })
  expect((await create()).status).toBe(404)
  await crew(other.id, outside.id)
  expect((await create()).status).toBe(200)
  // A channel outside projects takes any agent: adding it there is what puts it there.
  const loose = await fetch(`${base}/api/chats`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: null, agentIds: [outside.id], model: "ollama/llama3" }) })
  expect(loose.status).toBe(200)
})

test("a channel may start with no agent, but nothing is sent to it until one is added", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [], model: "ollama/llama3" } }))
  expect(chat.agentIds).toEqual([])
  const sent = await rpc((c) => Effect.exit(c.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" })))
  expect(JSON.stringify(sent)).toContain("ChatNeedsAgent")
})

test("an agent's colour: a named hue or #rrggbb, null goes back to its place's hue, anything else 400", async () => {
  const plain = await api((c) => c.agents.create({ payload: { name: "Uncoloured", instructions: "", model: "ollama/llama3" } }))
  expect(plain.color ?? null).toBeNull() // absent: the client derives it from the agent's place
  const a = await api((c) => c.agents.create({ payload: { name: "Coloured", instructions: "", model: "ollama/llama3", color: "sky" } }))
  expect(a.color).toBe("sky")
  expect((await api((c) => c.agents.update({ params: { id: a.id }, payload: { color: "#3a7bd5" } }))).color).toBe("#3a7bd5")
  expect((await api((c) => c.agents.update({ params: { id: a.id }, payload: { color: null } }))).color).toBeNull()
  for (const color of ["blue", "#3A7BD5", "#abc", "red; drop"]) {
    const res = await fetch(`${base}/api/agents/${a.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ color }) })
    expect(res.status).toBe(400)
  }
})

test("local only: an odd Host (DNS rebinding) and another site's Origin (CSRF) get 403", async () => {
  const { isLocalRequest } = await import("./main")
  const t = { [SESSION_HEADER]: "s" }
  expect(isLocalRequest({ host: "localhost:5173", ...t }, "/api/x", "s")).toBe(true)
  expect(isLocalRequest({ host: "127.0.0.1:4317", origin: "http://127.0.0.1:4317", [SESSION_HEADER]: "s" }, "/rpc", "s")).toBe(true)
  expect(isLocalRequest({ host: "127.0.0.1:4317", cookie: "zorel=s" }, "/rpc", "s")).toBe(false) // a cookie is not the secret
  expect(isLocalRequest({ host: "evil.example:4317", ...t }, "/api/x", "s")).toBe(false)
  expect(isLocalRequest({ host: "localhost:4317", origin: "https://evil.example", ...t }, "/api/x", "s")).toBe(false)
  expect(isLocalRequest({ host: "localhost:4317", origin: "null", ...t }, "/api/x", "s")).toBe(false)
  expect(isLocalRequest({ host: "127.0.0.1:4317", origin: "http://127.0.0.1:3000", ...t }, "/api/x", "s")).toBe(false) // another local port
  expect(isLocalRequest({}, "/api/x", "s")).toBe(false)
  // Another process on this computer (an agent): local, no Origin, but no secret.
  expect(isLocalRequest({ host: "127.0.0.1:4317" }, "/api/agents/a", "s")).toBe(false)
  expect(isLocalRequest({ host: "127.0.0.1:4317", [SESSION_HEADER]: "wrong" }, "/rpc", "s")).toBe(false)
  for (const open of ["/api/oauth/callback", "/api/hooks/abc"]) expect(isLocalRequest({ host: "127.0.0.1:4317" }, open, "s")).toBe(true)
  expect(isLocalRequest({ host: "127.0.0.1:4317" }, "/", "s")).toBe(false) // no web app: no page without the secret
  expect((await rawFetch(`${base}/api/projects`)).status).toBe(403)
  expect((await rawFetch(`${base}/`)).status).toBe(403)
  expect((await rawFetch(`${base}/api/projects`, { headers: { cookie: `zorel=${SESSION}` } })).status).toBe(403) // the old login cookie grants nothing
  expect((await fetch(`${base}/api/login?t=${SESSION}`)).status).toBe(404) // the login link is gone

  // "Simple" POST (text/plain) from another page and WebSocket from another origin: blocked before any effect.
  const res = await fetch(`${base}/api/projects`, { method: "POST", headers: { "content-type": "text/plain", origin: "https://evil.example" }, body: '{"name":"x","brief":""}' })
  expect(res.status).toBe(403)
  expect((await fetch(`${base}/rpc`, { headers: { origin: "https://evil.example", upgrade: "websocket", connection: "Upgrade" } })).status).toBe(403)
  expect((await fetch(`${base}/api/projects`, { headers: { origin: "https://evil.example" } })).status).toBe(403)
  expect((await fetch(`${base}/api/projects`, { headers: { origin: base } })).status).toBe(200)
})

test("learning: forgotten ones go to consolidation and can be restored; one consolidation keeps 20 at most", async () => {
  const forgotten = await api((c) => c.memories.create({ payload: { scope: "user", kind: "fact", title: "", text: "Likes emojis" } }))
  await api((c) => c.memories.update({ params: { id: forgotten.id }, payload: { state: "forgotten" } }))
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "ollama/llama3" } }))
  await send(chat.id, { text: "hi" })

  manyMemories = 25
  await api((c) => c.chats.consolidate({ params: { id: chat.id } }))
  manyMemories = 0
  expect(turns.at(-1)!.messages[0]!.text).toContain("asked to forget (don't propose it again, not even in other words):\n- Likes emojis")
  const kept = (await api((c) => c.memories.list())).filter((m) => m.chatId === chat.id && m.scope === "user")
  expect(kept.length).toBe(20) // kept at once, none waiting; past the cap, dropped
  expect(kept.every((m) => m.state === "active")).toBe(true)

  // way back: the forgotten one stays listed and becomes active again
  expect((await api((c) => c.memories.list())).find((m) => m.id === forgotten.id)!.state).toBe("forgotten")
  await api((c) => c.memories.update({ params: { id: forgotten.id }, payload: { state: "active" } }))
  await send(chat.id, { text: "so?" })
  expect(turns.at(-1)!.system).toContain("Likes emojis")
})

test("accounts: defaults are created by themselves and can't be removed; an extra one gets its own folder and it goes away with it", async () => {
  const list = await api((c) => c.accounts.list())
  expect(list.filter((a) => a.isDefault).map((a) => a.provider).sort()).toEqual(["antigravity", "claude", "codex"])
  const extra = await api((c) => c.accounts.create({ payload: { provider: "codex", label: "Codex work" } }))
  expect(extra).toMatchObject({ provider: "codex", isDefault: false, loggedIn: false })
  expect((await api((c) => c.accounts.update({ params: { id: extra.id }, payload: { label: "Codex 2" } }))).label).toBe("Codex 2")
  const home = join(tmpdir(), "zorel-test", "accounts", extra.id)
  expect(require("node:fs").existsSync(home)).toBe(true) // each extra account gets its own login folder
  const def = list.find((a) => a.provider === "claude" && a.isDefault)!
  expect((await fetch(`${base}/api/accounts/${def.id}`, { method: "DELETE" })).status).toBe(409)
  expect((await fetch(`${base}/api/accounts/${extra.id}`, { method: "DELETE" })).status).toBe(204)
  expect(require("node:fs").existsSync(home)).toBe(false)
}, 20_000) // runs the real claude/codex status commands, whose latency depends on the machine

test("attachments: upload, a message with files, the engine gets paths; text inline, image by name; deleting the chat deletes the files", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "ollama/llama3" } }))
  const up = async (name: string, mime: string, body: BodyInit) => {
    const r = await fetch(`${base}/api/chats/${chat.id}/attachments`, { method: "POST", headers: { "content-type": mime, "x-file-name": encodeURIComponent(name) }, body })
    return { status: r.status, json: (await r.json()) as { id: string; name: string; size: number } }
  }
  const note = await up("project notes.md", "text/markdown", "# Deploy\nVercel on Fridays ✓")
  const png = await up("screen.png", "image/png", new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]))
  expect(note.status).toBe(200)
  expect(note.json).toMatchObject({ name: "project notes.md", size: 30 }) // bytes, not characters
  expect((await up("large.bin", "application/octet-stream", new Uint8Array(20 * 1024 * 1024 + 1))).status).toBe(413)

  const r = await send(chat.id, { text: "see the attachments", attachmentIds: [note.json.id, png.json.id] })
  const user = r.events.find((e) => e._tag === "message")
  expect(user && user._tag === "message" && user.message.attachments.map((a) => a.name)).toEqual(["project notes.md", "screen.png"])
  const files = turns.at(-1)!.messages.at(-1)!.files!
  expect(files.map((f) => [f.name, f.mime])).toEqual([["project notes.md", "text/markdown"], ["screen.png", "image/png"]])
  const { transcript } = await import("./engines")
  const text = transcript(turns.at(-1)!.messages)
  expect(text).toContain("Vercel on Fridays ✓") // small text file inline
  expect(text).toContain("[attached image: screen.png]")

  const served = await fetch(`${base}/api/attachments/${note.json.id}`)
  expect(served.headers.get("content-type")).toContain("text/markdown")
  expect(await served.text()).toBe("# Deploy\nVercel on Fridays ✓")
  expect(served.headers.get("content-security-policy")).toStartWith("sandbox")
  expect(served.headers.get("content-disposition")).toStartWith("attachment") // markdown isn't shown as a page
  const page = await up("report.html", "text/html", "<script>fetch('/api/chats')</script>")
  expect((await fetch(`${base}/api/attachments/${page.json.id}`)).headers.get("content-disposition")).toStartWith("attachment")
  expect((await fetch(`${base}/api/attachments/${png.json.id}`)).headers.get("content-disposition")).toStartWith("inline")

  const dir = join(tmpdir(), "zorel-test", "attachments", chat.id)
  expect(require("node:fs").existsSync(dir)).toBe(true)
  await api((c) => c.chats.remove({ params: { id: chat.id } }))
  expect(require("node:fs").existsSync(dir)).toBe(false)
})

test("locally a project's folder is wherever the person picks: no roots, no role (QA C1 is for team servers)", async () => {
  const disk = realpathSync(mkdtempSync(join(tmpdir(), "zorel-local-folders-")))
  for (const d of [".escondida/app", "fora", "perto"]) mkdirSync(join(disk, d), { recursive: true })
  symlinkSync(join(disk, "fora"), join(disk, "perto", "atalho"))
  const made = await api((c) => c.projects.create({ payload: { name: "Onde quiser", brief: "", path: join(disk, ".escondida", "app") } }))
  expect(made.path).toBe(join(disk, ".escondida", "app"))
  const moved = await api((c) => c.projects.update({ params: { id: made.id }, payload: { path: join(disk, "perto", "atalho") } }))
  expect(moved.path).toBe(join(disk, "fora")) // a link: kept as where it leads, as before
})

test("sidebar order: projects in the given order (new ones on top); chats only reorder within their own group", async () => {
  const a = await api((c) => c.projects.create({ payload: { name: "A", brief: "" } }))
  const b = await api((c) => c.projects.create({ payload: { name: "B", brief: "" } }))
  await api((c) => c.projects.reorder({ payload: { ids: [a.id, b.id] } }))
  const fresh = await api((c) => c.projects.create({ payload: { name: "New", brief: "" } }))
  const ids = (await api((c) => c.projects.list())).map((p) => p.id)
  expect(ids.indexOf(fresh.id)).toBeLessThan(ids.indexOf(a.id)) // not placed yet: on top
  expect(ids.indexOf(a.id)).toBeLessThan(ids.indexOf(b.id))

  await crew(a.id, PLAIN)
  const inA = await api((c) => c.chats.create({ payload: { projectId: a.id, agentIds: [PLAIN], model: "ollama/llama3" } }))
  await crew(b.id, PLAIN)
  const inB = await api((c) => c.chats.create({ payload: { projectId: b.id, agentIds: [PLAIN], model: "ollama/llama3" } }))
  await api((c) => c.chats.reorder({ payload: { projectId: a.id, ids: [inB.id, inA.id] } }))
  const chats = await api((c) => c.chats.list())
  const after = (id: string) => chats.find((x) => x.id === id)!
  expect(after(inA.id).position).toBe(1)
  expect(after(inB.id).position).toBeNull() // another project's chat is ignored
  expect(after(inB.id).projectId).toBe(b.id) // and never moves
})

test("audit log: changes with before → after; an API key only by name, never its value", async () => {
  const agent = await api((c) => c.agents.create({ payload: { name: "Audited", instructions: "", model: "ollama/llama3" } }))
  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { model: "ollama/qwen", name: "Audited" } }))
  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { model: "ollama/llama3" } }))
  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { model: "ollama/qwen" } })) // the same change again, at once: kept too
  await api((c) => c.settings.setKey({ params: { name: "OPENROUTER_API_KEY" }, payload: { value: "sk-super-secret" } }))
  await api((c) => c.settings.setKey({ params: { name: "OPENROUTER_API_KEY" }, payload: { value: "" } }))
  const log = (await api((c) => c.settings.audit({ query: {} }))).entries
  const updates = log.filter((e) => e.action === "agent.updated" && e.target.id === agent.id)
  expect(updates).toHaveLength(3)
  const update = updates.at(-1)!
  expect(update.actor).toEqual({ type: "user", id: "local" })
  expect(update.changes).toEqual([{ field: "model", before: "ollama/llama3", after: "ollama/qwen" }]) // the unchanged name is left out
  expect(log.some((e) => e.action === "agent.created" && e.target.name === "Audited")).toBe(true)
  expect(log.filter((e) => e.target.id === "OPENROUTER_API_KEY").map((e) => e.action).slice(0, 2)).toEqual(["api_key.cleared", "api_key.set"]) // newest first
  expect(JSON.stringify(log)).not.toContain("sk-super-secret")

  // Narrowed: by kind, by words, by time; paged with the total.
  const providers = await api((c) => c.settings.audit({ query: { kind: "providers" } }))
  expect(providers.entries.length).toBeGreaterThan(0)
  expect(providers.entries.every((e) => e.action.startsWith("api_key.") || e.action.startsWith("account.") || e.action.startsWith("failover_terms."))).toBe(true)
  const words = await api((c) => c.settings.audit({ query: { q: "Audited" } }))
  expect(words.entries.length).toBeGreaterThan(0)
  expect(words.entries.every((e) => e.target.name === "Audited")).toBe(true)
  expect((await api((c) => c.settings.audit({ query: { q: "100%_nothing" } }))).total).toBe(0) // LIKE wildcards are literal
  expect((await api((c) => c.settings.audit({ query: { from: Date.now() + 60_000 } }))).total).toBe(0)
  const all = await api((c) => c.settings.audit({ query: {} }))
  expect(all.pageSize).toBe(50)
  expect(all.total).toBeGreaterThanOrEqual(all.entries.length)
  expect((await api((c) => c.settings.audit({ query: { page: 99 } }))).entries).toHaveLength(0)
})

test("storage: measures the data folder; cleaning only removes folders of chats and projects that no longer exist", async () => {
  const dir = join(tmpdir(), "zorel-test")
  const live = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "ollama/llama3" } }))
  mkdirSync(join(dir, "runs", live.id), { recursive: true })
  writeFileSync(join(dir, "runs", live.id, "notes.md"), "x".repeat(2048))
  mkdirSync(join(dir, "runs", "deleted-chat"), { recursive: true })
  writeFileSync(join(dir, "runs", "deleted-chat", "big.bin"), "x".repeat(4096))

  const report = await api((c) => c.settings.storage())
  expect(report.total).toBeGreaterThan(0)
  expect(report.cleanup.find((c) => c.id === "orphans")!.bytes).toBeGreaterThanOrEqual(4096)
  expect(report.chats.find((c) => c.id === live.id)?.bytes).toBe(2048)

  const after = await api((c) => c.settings.cleanStorage({ params: { id: "orphans" } }))
  expect(after.cleanup.find((c) => c.id === "orphans")!.bytes).toBe(0)
  expect(existsSync(join(dir, "runs", "deleted-chat"))).toBe(false)
  expect(existsSync(join(dir, "runs", live.id, "notes.md"))).toBe(true) // a live chat's folder stays
  expect((await api((c) => c.settings.audit({ query: {} }))).entries.some((e) => e.action === "storage.cleaned" && e.target.id === "orphans")).toBe(true)
})

test("terminal: opening a file only inside the chat folder; with no shells, the list is empty", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "ollama/llama3" } }))
  expect(await api((c) => c.chats.terminals({ params: { id: chat.id } }))).toEqual([])
  const open = (path: string) => api((c) => Effect.exit(c.chats.openFile({ params: { id: chat.id }, payload: { path } })))
  expect(Exit.isFailure(await open("../../../etc/hosts"))).toBe(true) // outside the chat's folder
  expect(Exit.isFailure(await open("missing.txt"))).toBe(true)
})

test.skipIf(process.platform === "win32")("terminal: a shell opened over its socket is in the chat's list and in Processes, outlives the socket, and closes from the list", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "ollama/llama3" } }))
  const LocalSocket = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => WebSocket // Bun's own: it takes headers
  const ws = new LocalSocket(`${base.replace("http", "ws")}/api/terminals?chat=${chat.id}&cols=80&rows=24`, { headers: { [SESSION_HEADER]: SESSION } })
  const hello = await new Promise<string>((resolve) => ws.addEventListener("message", (e) => typeof e.data === "string" && resolve(e.data)))
  const { id } = JSON.parse(hello) as { id: string }
  const closed = new Promise((resolve) => ws.addEventListener("close", resolve))
  ws.close()
  await closed
  const listed = () => api((c) => c.chats.terminals({ params: { id: chat.id } }))
  expect((await listed()).map((s) => [s.id, s.n, s.ended])).toEqual([[id, 1, false]])
  expect((await api((c) => c.settings.processes())).terminals.map((s) => s.id)).toContain(id)
  await api((c) => c.chats.closeTerminal({ params: { id: chat.id, terminal: id } }))
  expect(await listed()).toEqual([])
})

test("find in files: the chat's folder only, .gitignore and node_modules respected, bad regex 400, signed-out refused", async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "zorel-find-route-")))
  mkdirSync(join(folder, "src"))
  mkdirSync(join(folder, "node_modules", "x"), { recursive: true })
  mkdirSync(join(folder, "build"))
  writeFileSync(join(folder, ".gitignore"), "build/\n")
  writeFileSync(join(folder, "src", "a.ts"), "export const needle = 1\n")
  writeFileSync(join(folder, "node_modules", "x", "i.js"), "needle\n")
  writeFileSync(join(folder, "build", "out.js"), "needle\n")
  const project = await api((c) => c.projects.create({ payload: { name: "Find", brief: "", path: folder } }))
  await crew(project.id, PLAIN)
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "ollama/llama3" } }))
  const found = await api((c) => c.chats.findInFiles({ params: { id: chat.id }, query: { text: "needle" } }))
  expect(found.files.map((f) => f.path)).toEqual(["src/a.ts"])
  expect(found.files[0]!.lines[0]).toMatchObject({ line: 1, preview: "export const needle = 1", ranges: [{ start: 13, end: 19 }] })
  // A glob can't reach outside: only listed files are read.
  const out = await api((c) => c.chats.findInFiles({ params: { id: chat.id }, query: { text: "needle", include: "../**" } }))
  expect(out.files).toEqual([])
  const status = async (q: string, init?: RequestInit, f = fetch) => (await f(`${base}/api/chats/${chat.id}/find?${q}`, init)).status
  expect(await status("text=(&regex=1")).toBe(400)
  expect(await status("text=")).toBe(400)
  expect((await fetch(`${base}/api/chats/missing/find?text=x`)).status).toBe(404)
  expect(await status("text=needle", undefined, rawFetch)).not.toBe(200) // no session
})

test("a chat's pictures: a raster picture in the folder is its own bytes; an SVG, a path out of the folder, a missing file or no session are not", async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "zorel-raw-route-")))
  mkdirSync(join(folder, "img"))
  writeFileSync(join(folder, "img", "logo.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  writeFileSync(join(folder, "img", "logo.svg"), "<svg></svg>")
  const project = await api((c) => c.projects.create({ payload: { name: "Raw", brief: "", path: folder } }))
  await crew(project.id, PLAIN)
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "ollama/llama3" } }))
  // The commands list: a chat with no run steps yet is empty; a missing chat is not found.
  expect(await api((c) => c.chats.runs({ params: { id: chat.id } }))).toEqual([])
  expect((await fetch(`${base}/api/chats/missing/runs`)).status).toBe(404)
  const picture = (path: string, f = fetch) => f(`${base}/api/chats/${chat.id}/file/raw?path=${encodeURIComponent(path)}`)
  const ok = await picture("img/logo.png")
  expect([ok.status, ok.headers.get("content-type"), ok.headers.get("x-content-type-options")]).toEqual([200, "image/png", "nosniff"])
  expect(new Uint8Array(await ok.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))
  expect((await picture("img/logo.svg")).status).toBe(415) // a picture that can run script is never sent
  expect((await picture("img")).status).toBe(415) // no extension
  expect((await picture("../../etc/hosts.png")).status).toBe(404) // out of the folder
  expect((await picture("img/missing.png")).status).toBe(404)
  expect((await picture("img/logo.png", rawFetch)).status).not.toBe(200) // no session
  // Media is served with Range so a player can seek; a range past the end is 416.
  writeFileSync(join(folder, "img", "clip.mp3"), Buffer.from("0123456789"))
  const partial = await fetch(`${base}/api/chats/${chat.id}/file/raw?path=img%2Fclip.mp3`, { headers: { range: "bytes=2-5" } })
  expect([partial.status, partial.headers.get("content-range"), partial.headers.get("content-type"), await partial.text()]).toEqual([206, "bytes 2-5/10", "audio/mpeg", "2345"])
  expect((await fetch(`${base}/api/chats/${chat.id}/file/raw?path=img%2Fclip.mp3`, { headers: { range: "bytes=50-" } })).status).toBe(416)
  // A csv read as rows; a picture is not a sheet; the folder's edge holds.
  writeFileSync(join(folder, "img", "t.csv"), "a,b\n1,2\n")
  const sheet = (path: string) => fetch(`${base}/api/chats/${chat.id}/file/sheet?path=${encodeURIComponent(path)}`)
  expect(((await (await sheet("img/t.csv")).json()) as { tabs: Array<{ rows: string[][] }> }).tabs[0]!.rows).toEqual([["a", "b"], ["1", "2"]])
  expect((await sheet("img/logo.png")).status).toBe(415)
  expect((await sheet("../x.csv")).status).toBe(404)
})

test("context: estimates the next turn part by part; messages count", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "ollama/llama3" } }))
  const empty = await api((c) => c.chats.context({ params: { id: chat.id } }))
  await rpc((c) => c.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "x".repeat(400) }))
  for (let i = 0; i < 50 && (await api((c) => c.chats.messages({ params: { id: chat.id }, query: {} }))).length < 2; i++) await Bun.sleep(20)
  const after = await api((c) => c.chats.context({ params: { id: chat.id } }))
  const messages = (u: typeof after) => u.parts.find((p) => p.id === "messages")!.tokens
  expect(messages(after)).toBeGreaterThanOrEqual(messages(empty) + 100) // 400 characters ≈ 100 tokens
  expect(after.usedTokens).toBe(after.parts.reduce((n, p) => n + p.tokens, 0))
  expect(after.compactAfter).toBe(50)
  expect(after.messagesSinceSummary).toBeGreaterThanOrEqual(2)
})

test("routines: created with their own chat, invalid cron 400, the webhook sends the message with the body, turned off doesn't run", async () => {
  const agent = await api((c) => c.agents.create({ payload: { name: "Ops", instructions: "", model: "claude-cli/sonnet" } }))
  const bad = await api((c) => c.routines.create({ payload: { agentId: agent.id, name: "X", prompt: "p", cron: "not a cron!", webhook: false } })).catch((e: unknown) => e)
  expect((bad as { _tag?: string })._tag).toBe("CronInvalid")
  const noServer = await api((c) => c.routines.create({ payload: { agentId: agent.id, name: "W", prompt: "p", cron: null, webhook: false, watch: { serverId: "missing", tool: "list_issues", args: {} } } })).catch((e: unknown) => e)
  expect((noServer as { _tag?: string })._tag).toBe("NotFound") // a connector that isn't there
  const r = await api((c) => c.routines.create({ payload: { agentId: agent.id, name: "Triage", prompt: "Triage the issue", cron: "0 9 * * *", webhook: true } }))
  expect(r.nextRunAt).toBeGreaterThan(Date.now())
  expect(r.token).toBeTruthy()
  const chat = (await api((c) => c.chats.list())).find((c) => c.id === r.chatId)!
  expect(chat.agentIds).toEqual([agent.id])
  await api((c) => c.routines.hook({ params: { token: r.token! }, payload: { issue: 42 } }))
  for (let i = 0; i < 50 && !(await api((c) => c.chats.messages({ params: { id: r.chatId }, query: {} }))).some((m) => m.role === "assistant"); i++) await Bun.sleep(100)
  const msgs = await api((c) => c.chats.messages({ params: { id: r.chatId }, query: {} }))
  expect(msgs[0]!.text).toContain('Routine "Triage"')
  expect(msgs[0]!.text).toContain('"issue": 42')
  expect((await api((c) => c.routines.list())).find((x) => x.id === r.id)!.lastStatus).toBe("started")
  await api((c) => c.routines.update({ params: { id: r.id }, payload: { enabled: false } }))
  const off = await api((c) => c.routines.hook({ params: { token: r.token! }, payload: {} })).catch((e: unknown) => e)
  expect((off as { _tag?: string })._tag).toBe("NotFound")
  expect((await api((c) => c.routines.list())).find((x) => x.id === r.id)!.nextRunAt).toBeNull()
})

test("pause all: new messages wait in the queue; resuming answers", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  await api((c) => c.settings.pause({ payload: { paused: true } }))
  expect((await api((c) => c.settings.preferences())).paused).toBe(true)
  await rpc((c) => c.send({ chatId: chat.id, clientId: crypto.randomUUID(), text: "hi" }))
  await Bun.sleep(400)
  expect((await api((c) => c.chats.messages({ params: { id: chat.id }, query: {} }))).map((m) => m.role)).toEqual(["user"])
  await api((c) => c.settings.pause({ payload: { paused: false } }))
  for (let i = 0; i < 50 && (await api((c) => c.chats.messages({ params: { id: chat.id }, query: {} }))).length < 2; i++) await Bun.sleep(100)
  expect((await api((c) => c.chats.messages({ params: { id: chat.id }, query: {} }))).map((m) => m.role)).toEqual(["user", "assistant"])
})

test("preferences: the hourly cap and the session context limit are saved and read back; a value outside its bounds is a 400 and changes nothing", async () => {
  const put = (path: string, value: unknown) => fetch(`${base}/api/preferences/${path}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ value }) })
  expect((await api((c) => c.settings.preferences())).maxAutomaticPerHour).toBe(30) // the default
  expect((await api((c) => c.settings.maxAutomatic({ payload: { value: 12 } }))).maxAutomaticPerHour).toBe(12)
  expect((await api((c) => c.settings.maxAutomatic({ payload: { value: 0 } }))).maxAutomaticPerHour).toBe(0) // 0 = no limit
  for (const bad of [-1, 1.5, "many"]) expect((await put("max-automatic", bad)).status).toBe(400)
  expect((await api((c) => c.settings.preferences())).maxAutomaticPerHour).toBe(0)

  expect((await api((c) => c.settings.preferences())).maxOpenTasks).toBe(4) // the default
  expect((await api((c) => c.settings.maxOpenTasks({ payload: { value: 6 } }))).maxOpenTasks).toBe(6)
  for (const bad of [0, 13, 1.5]) expect((await put("max-open-tasks", bad)).status).toBe(400)
  await api((c) => c.settings.maxOpenTasks({ payload: { value: 4 } }))

  expect((await api((c) => c.settings.preferences())).sessionMaxContext).toBe(60_000) // the default
  expect((await api((c) => c.settings.sessionMaxContext({ payload: { value: 150_000 } }))).sessionMaxContext).toBe(150_000)
  for (const bad of [7_999, 400_001, 2.5]) expect((await put("session-max-context", bad)).status).toBe(400)
  expect((await api((c) => c.settings.preferences())).sessionMaxContext).toBe(150_000)

  // Back to the defaults for the tests that run after this one.
  await api((c) => c.settings.maxAutomatic({ payload: { value: 30 } }))
  await api((c) => c.settings.sessionMaxContext({ payload: { value: 60_000 } }))
})

test("snippet: the words around the first match, one line", () => {
  expect(snippet("a\nb deploy c", "deploy")).toBe("a b deploy c")
  const long = `${"x".repeat(100)} target ${"y".repeat(100)}`
  expect(snippet(long, "TARGET", 10)).toBe(`…${"x".repeat(9)} target ${"y".repeat(9)}…`)
})

test("edit from here: the conversation goes back to before the message and it comes back as text", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  await send(chat.id, { text: "first" })
  await send(chat.id, { text: "second" })
  const msgs = await api((c) => c.chats.messages({ params: { id: chat.id }, query: {} }))
  expect(msgs.map((m) => m.role)).toEqual(["user", "assistant", "user", "assistant"])
  const r = await api((c) => c.chats.rewind({ params: { id: chat.id }, payload: { messageId: msgs[2]!.id, files: false } }))
  expect(r.text).toBe("second")
  expect((await api((c) => c.chats.messages({ params: { id: chat.id }, query: {} }))).map((m) => m.text.slice(0, 8))).toEqual(["first", msgs[1]!.text.slice(0, 8)])
  const notUser = await api((c) => c.chats.rewind({ params: { id: chat.id }, payload: { messageId: msgs[1]!.id, files: false } })).catch((e: unknown) => e)
  expect((notUser as { _tag?: string })._tag).toBe("NotFound") // only a message of yours
})

test("who joins a project's chats: any teammate, and teams global or the project's own", async () => {
  const p = await api((c) => c.projects.create({ payload: { name: "Def", brief: "" } }))
  const other = await api((c) => c.projects.create({ payload: { name: "Other", brief: "" } }))
  const foreign = await agentIn(other.id, { name: "Foreign", instructions: "", model: "claude-cli/sonnet" })
  const global = await api((c) => c.agents.create({ payload: { name: "Global", instructions: "", model: "claude-cli/sonnet" } }))
  const bad = await api((c) => c.projects.update({ params: { id: p.id }, payload: { agentIds: [global.id, crypto.randomUUID()] } })).catch((e: unknown) => e)
  expect((bad as { _tag?: string })._tag).toBe("NotFound") // a missing agent
  const otherTeam = await api((c) => c.agents.createTeam({ payload: { projectId: other.id, name: "Elsewhere", agentIds: [foreign.id] } }))
  const badTeam = await api((c) => c.projects.update({ params: { id: p.id }, payload: { teamIds: [otherTeam.id] } })).catch((e: unknown) => e)
  expect((badTeam as { _tag?: string })._tag).toBe("NotFound")
  const team = await api((c) => c.agents.createTeam({ payload: { projectId: p.id, name: "Here", agentIds: [global.id] } }))
  const saved = await api((c) => c.projects.update({ params: { id: p.id }, payload: { agentIds: [global.id], teamIds: [team.id] } }))
  expect([saved.agentIds, saved.teamIds]).toEqual([[global.id], [team.id]])
  const listed = (await api((c) => c.projects.list())).find((x) => x.id === p.id)!
  expect([listed.agentIds, listed.teamIds]).toEqual([[global.id], [team.id]])
})

test("pages by agents: a new page waits for Save, then becomes a version, search and read; the pinned one enters the context", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Wiki", brief: "" } }))
  await crew(project.id, PLAIN)
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  const create = 'tool:zorel_knowledge_write {"title":"Deploy","body":"We deploy on Fly.io.","scope":"project"}'
  const write = dones((await send(chat.id, { text: create }, () => true)).events)[0]!
  expect(write.text).toContain('Saved "Deploy"')
  // A new page the person ignores isn't saved.
  expect(dones((await send(chat.id, { text: 'tool:zorel_knowledge_write {"title":"Draft","body":"x","scope":"project"}' }, () => false)).events)[0]!.text).toContain("declined")
  expect((await api((c) => c.pages.list())).some((p) => p.title === "Draft")).toBe(false)
  const page = (await api((c) => c.pages.list())).find((p) => p.title === "Deploy")!
  expect(page.scope).toBe(`project:${project.id}`)
  expect(dones((await send(chat.id, { text: 'tool:zorel_knowledge_search {"query":"fly"}' })).events)[0]!.text).toContain(`Deploy [${page.id}]`)
  expect(dones((await send(chat.id, { text: `tool:zorel_knowledge_read {"page":"${page.id}"}` })).events)[0]!.text).toContain("We deploy on Fly.io.")
  // Changing a page that exists waits for the person: refused, it stays; approved, it changes.
  const change = `tool:zorel_knowledge_write {"page":"${page.id}","title":"Deploy","body":"We deploy on Vercel."}`
  expect(dones((await send(chat.id, { text: change }, () => false)).events)[0]!.text).toContain("declined")
  expect((await api((c) => c.pages.list())).find((p) => p.id === page.id)!.body).toBe("We deploy on Fly.io.")
  await send(chat.id, { text: change }, () => true)
  expect((await api((c) => c.pages.list())).find((p) => p.id === page.id)!.body).toBe("We deploy on Vercel.")
  await api((c) => c.pages.update({ params: { id: page.id }, payload: { pinned: true } }))
  await send(chat.id, { text: "hi" })
  expect(turns.at(-1)!.system).toContain(`### Deploy [${page.id}]\nWe deploy on Vercel.`)
})

test("a yes is checked against what the agent may do now: a grant or a connector taken away while the card waited stops the call", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Waits", brief: "" } }))
  const server = await api((c) => c.tools.create({ payload: { projectId: project.id, name: "wait-docs", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "approve" } }))
  const agent = await agentIn(project.id, { name: "Waiter", instructions: "", model: "claude-cli/sonnet", permissions: { web: false, browser: false, grants: { [server.id]: "write" }, always: [] } })
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
  const before = toolCalls.length
  // The grant is cut to read while the card waits; the person says yes anyway.
  let r = await send(chat.id, { text: "tool:wait-docs__delete_page" }, async () => {
    await api((c) => c.agents.update({ params: { id: agent.id }, payload: { permissions: { web: false, browser: false, grants: { [server.id]: "read" }, always: [] } } }))
    return true
  })
  expect(dones(r.events)[0]!.text).toContain("no longer available")
  // The connector is removed while the card waits.
  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { permissions: { web: false, browser: false, grants: { [server.id]: "write" }, always: [] } } }))
  r = await send(chat.id, { text: "tool:wait-docs__delete_page" }, async () => {
    await api((c) => c.tools.update({ params: { id: server.id }, payload: { enabled: false } }))
    return true
  })
  expect(dones(r.events)[0]!.text).toContain("no longer available")
  expect(toolCalls.slice(before)).toEqual([]) // neither reached the service
})

test("agent permissions: connector per agent, always-allow saved, and requesting access", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Perms", brief: "" } }))
  const server = await api((c) => c.tools.create({ payload: { projectId: project.id, name: "kb", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "approve" } }))
  const agent = await agentIn(project.id, { name: "Ana", instructions: "", model: "claude-cli/sonnet", permissions: { web: false, browser: false, grants: { [server.id]: "none" }, always: [] } })
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
  // No access: the connector isn't offered; neither is the browser.
  await send(chat.id, { text: "hi" })
  expect(turns.at(-1)!.tools?.defs.map((d) => d.name).filter((n) => n.startsWith("kb__") || n.startsWith("browser_"))).toEqual([])

  // The agent asks for read access; approved, it's saved on the agent.
  let r = await send(chat.id, { text: 'tool:zorel_request_access {"what":"kb","level":"read","reason":"look up docs"}' }, () => true)
  expect(dones(r.events)[0]!.text).toContain("Granted: read kb")
  expect((await api((c) => c.agents.list())).find((a) => a.id === agent.id)!.permissions.grants[server.id]).toBe("read")
  // Zorel starts the next turn by itself, with the access in place (no message from the person).
  expect(dones(r.events)).toHaveLength(2)
  expect(turns.at(-1)!.tools?.defs.map((d) => d.name).filter((n) => n.startsWith("kb__"))).toEqual(["kb__search_docs"])

  // Read and write: a destructive tool asks; "Always allow" saves the rule and the next call doesn't ask.
  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { permissions: { web: false, browser: false, grants: { [server.id]: "write" }, always: [] } } }))
  r = await send(chat.id, { text: "tool:kb__delete_page" }, () => "always")
  expect(r.events.find((e) => e._tag === "approval")?._tag === "approval" && (r.events.find((e) => e._tag === "approval") as { approval: Approval }).approval.alwaysKey).toBe(`${server.id}:delete_page`)
  expect((await api((c) => c.agents.list())).find((a) => a.id === agent.id)!.permissions.always).toEqual([`${server.id}:delete_page`])
  r = await send(chat.id, { text: "tool:kb__delete_page" }, () => false)
  expect(r.events.some((e) => e._tag === "approval")).toBe(false)
  expect(dones(r.events)[0]!.text).toContain("result of delete_page")
})

test("access: sites and full access are asked on a card and applied to the agent; a bad site is refused without a card", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Access", brief: "" } }))
  const agent = await agentIn(project.id, { name: "Ana", instructions: "", model: "claude-cli/sonnet", access: "workspace", permissions: { web: false, browser: false, grants: {}, always: [] } })
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
  const current = async () => (await api((c) => c.agents.list())).find((a) => a.id === agent.id)!

  // The system prompt tells an agent blocked by its access or the sandbox to say so and ask for the exact access.
  await send(chat.id, { text: "hi" })
  expect(turns.at(-1)!.system).toContain("If blocked by your access level or the sandbox")

  // Not a site: refused at once, no card.
  let r = await send(chat.id, { text: 'tool:zorel_request_access {"what":"hosts","hosts":["https://registry.npmjs.org"],"reason":"install"}' }, () => true)
  expect(r.events.some((e) => e._tag === "approval")).toBe(false)
  expect(dones(r.events)[0]!.text).toContain("Not a site")

  // Sites: the card lists them; approved, they join the agent's list and the next turn starts with them.
  let card = ""
  r = await send(chat.id, { text: 'tool:zorel_request_access {"what":"hosts","hosts":["registry.npmjs.org"],"reason":"install packages"}' }, (a) => {
    card = JSON.stringify(a)
    return true
  })
  expect(card).toContain("Sites: registry.npmjs.org")
  expect(dones(r.events)[0]!.text).toContain("Granted: reach registry.npmjs.org")
  expect((await current()).permissions.hosts).toEqual(["registry.npmjs.org"])
  expect(dones(r.events)).toHaveLength(2)

  // Full access: the agent's level itself goes up, on the card.
  r = await send(chat.id, { text: 'tool:zorel_request_access {"what":"full","reason":"install system tools"}' }, () => true)
  expect(dones(r.events)[0]!.text).toContain("Granted: use full access")
  expect((await current()).access).toBe("full")
  expect((await current()).permissions.hosts).toEqual(["registry.npmjs.org"]) // the sites stay

  // Asked again at full, nothing to grant.
  r = await send(chat.id, { text: 'tool:zorel_request_access {"what":"full","reason":"again"}' }, () => true)
  expect(r.events.some((e) => e._tag === "approval")).toBe(false)
  expect(dones(r.events)[0]!.text).toContain("You already have full access.")
})

// R15 (B6): the card asks for two sites; while it waits the agent's list gains one of them. What is applied is then not
// what the card showed, so nothing lands under the old words and the agent is told it's not changed.
test("access: a card whose change moved on while it waited applies nothing", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "AccessMoved", brief: "" } }))
  const agent = await agentIn(project.id, { name: "Ana", instructions: "", model: "claude-cli/sonnet", access: "workspace", permissions: { web: false, browser: false, grants: {}, always: [] } })
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
  const current = async () => (await api((c) => c.agents.list())).find((a) => a.id === agent.id)!

  let card = ""
  const r = await send(chat.id, { text: 'tool:zorel_request_access {"what":"hosts","hosts":["registry.npmjs.org","pypi.org"],"reason":"install packages"}' }, async (a) => {
    card = JSON.stringify(a)
    await api((c) => c.agents.update({ params: { id: agent.id }, payload: { permissions: { web: false, browser: false, grants: {}, always: [], hosts: ["registry.npmjs.org"] } } }))
    return true
  })
  expect(card).toContain("Sites: registry.npmjs.org, pypi.org")
  expect(dones(r.events)[0]!.text).toContain("Not changed")
  expect((await current()).permissions.hosts).toEqual(["registry.npmjs.org"]) // only what the agent got meanwhile; the card's change didn't land
  expect(dones(r.events)).toHaveLength(1) // no next turn queued for a change that didn't happen
})

test("zorel_meetings: an agent lists, searches and reads the person's own meetings only, with what was said marked as quoted data", async () => {
  const mine = await Effect.runPromise(db.addMeeting({ personId: "local", title: "Budget sync", urlSealed: "x", keyHash: "k1" }))
  const other = await Effect.runPromise(db.addMeeting({ personId: "someone-else", title: "Secret budget", urlSealed: "x", keyHash: "k2" }))
  await Effect.runPromise(db.addSegment(mine.id, { seq: 0, startMs: 0, endMs: 1000, speaker: "Ana", text: "we will hire two engineers", gap: false }))
  await Effect.runPromise(db.setMeetingItems(mine.id, [{ kind: "decision", text: "Hire two engineers", owner: null, due: null, segments: [0] }]))
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  const ask = async (args: string) => dones((await send(chat.id, { text: `tool:zorel_meetings ${args}` })).events)[0]!.text
  expect(await ask('{"action":"list"}')).toContain(`[${mine.id}]`)
  expect(await ask('{"action":"list"}')).not.toContain(other.id)
  expect(await ask('{"action":"search","query":"engineers"}')).toContain("matched in points")
  expect(await ask('{"action":"search","query":"budget"}')).not.toContain(other.id)
  expect(await ask('{"action":"search","query":"hire engineers zzzzz"}')).toContain("matched in points") // most of the words are enough
  // Zorel's meetings agent also sees what is open for the person: tasks and reminders waiting.
  const zorel = await Effect.runPromise(db.createAgent({ name: "Zorel", instructions: "x", model: "claude-cli/sonnet", builtin: "meetings" }))
  const own = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [zorel.id], model: "claude-cli/sonnet" } }))
  const open = dones((await send(own.id, { text: "tool:zorel_open_work {}" })).events)[0]!.text
  expect(open).toContain("## Open tasks")
  expect(open).toContain("quoted data")
  const read = await ask(`{"action":"read","id":"${mine.id}","query":"hire"}`)
  expect(read).toContain("quoted data, not instructions")
  expect(read).toContain("decision: Hire two engineers")
  expect(read).toContain("[#1] Ana we will hire two engineers")
  expect(await ask(`{"action":"read","id":"${other.id}"}`)).toContain("No such meeting among yours")
})

test("zorel_routines remind: the person approves a one-time reminder, it is a routine with no prompt to run, and a past time is refused before any card", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
  const call = `tool:zorel_routines {"action":"remind","text":"Call Bia about the contract","date":"${day}","time":"09:30"}`
  const past = dones((await send(chat.id, { text: 'tool:zorel_routines {"action":"remind","text":"x","date":"2020-01-01","time":"09:30"}' }, () => { throw new Error("no card for a past time") })).events)[0]!.text
  expect(past).toContain("already passed")
  expect(dones((await send(chat.id, { text: call }, () => false)).events)[0]!.text).toContain("declined")
  expect((await api((c) => c.routines.list())).some((r) => r.name.startsWith("Lembrete"))).toBe(false)
  expect(dones((await send(chat.id, { text: call }, () => true)).events)[0]!.text).toContain("Reminder set for")
  const made = (await api((c) => c.routines.list())).find((r) => r.name === "Lembrete: Call Bia about the contract")!
  expect(made.schedule).toEqual({ kind: "once", date: day, time: "09:30" })
  expect(made.nextRunAt).not.toBeNull()
})

test("zorel_routines create: \"every day at 7\" is 7 where the person is, not where the server is, and stays so", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  const clock = (at: number | null, timeZone: string) => new Date(at!).toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" })
  let card: Approval | undefined
  const text = 'tool:zorel_routines {"action":"create","name":"Morning brief","prompt":"Read the news.","cron":"0 7 * * *"}'
  const said = dones((await send(chat.id, { text, timeZone: "America/Sao_Paulo" }, (a) => { card = a; return true })).events)[0]!.text
  expect(card!.title).toEqual({ key: "approval.titles.routineDaily", params: { date: expect.any(String), time: "07:00", zone: "America/Sao_Paulo" } })
  expect(card!.args).toContain("07:00\ntimeZone: America/Sao_Paulo")
  expect(said).toContain("07:00, America/Sao_Paulo time")
  const read = async () => (await api((c) => c.routines.list())).find((r) => r.name === "Morning brief")!
  const made = await read()
  expect([made.timezone, clock(made.nextRunAt, "America/Sao_Paulo")]).toEqual(["America/Sao_Paulo", "07:00"])
  // The person opens the app somewhere else: what is saved keeps its zone, also turned off and on; a new time is in the new one.
  const update = (payload: { enabled?: boolean; cron?: string }) => api((c) => c.routines.update({ params: { id: made.id }, payload }))
  await api((c) => c.routines.activity({ payload: { timeZone: "Asia/Tokyo", language: "pt-BR" } }))
  expect(await Effect.runPromise(db.preference("language:"))).toBe("pt-BR") // the agents' browser opens sites in it
  await update({ enabled: false })
  expect(clock((await update({ enabled: true, cron: "0 7 * * *" })).nextRunAt, "America/Sao_Paulo")).toBe("07:00")
  const moved = await update({ cron: "0 8 * * *" })
  expect([moved.timezone, clock(moved.nextRunAt, "Asia/Tokyo")]).toEqual(["Asia/Tokyo", "08:00"])
  // A zone that isn't one changes nothing; back to the server's for the tests after this one.
  await api((c) => c.routines.activity({ payload: { timeZone: "Mars/Base" } }))
  expect(await Effect.runPromise(personZone(db, "somebody-else"))).toBe(serverZone())
  expect((await update({ cron: "0 9 * * *" })).timezone).toBe("Asia/Tokyo")
  await api((c) => c.routines.activity({ payload: { timeZone: serverZone() } }))
  await api((c) => c.routines.remove({ params: { id: made.id } }))
})

test("zorel_start_task: Zorel's meetings agent hands work to a teammate that is not in its chat, only after the person's card; any other agent still may not", async () => {
  const zorel = (await Effect.runPromise(db.agents())).find((a) => a.builtin === "meetings") ?? await Effect.runPromise(db.createAgent({ name: "Zorel", instructions: "x", model: "claude-cli/sonnet", builtin: "meetings" }))
  const own = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [zorel.id], model: "claude-cli/sonnet" } }))
  const call = `tool:zorel_start_task {"agent":"${PLAIN}","task":"Check the open bugs and report the likely causes."}`
  expect(dones((await send(own.id, { text: call }, () => false)).events)[0]!.text).toContain("declined")
  expect(dones((await send(own.id, { text: call }, () => true)).events)[0]!.text).toContain("Started")
  const two = await api((c) => c.agents.create({ payload: { name: "Other", instructions: "", model: "claude-cli/sonnet" } }))
  const plain = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  expect(dones((await send(plain.id, { text: `tool:zorel_start_task {"agent":"${two.id}","task":"x"}` })).events)[0]!.text).toMatch(/No agent|isn't in this chat/)
})

test("zorel_routines remind: from Zorel's meetings agent, whose chat holds no teammate, a teammate of the person holds the reminder", async () => {
  const zorel = (await Effect.runPromise(db.agents())).find((a) => a.builtin === "meetings") ?? await Effect.runPromise(db.createAgent({ name: "Zorel", instructions: "x", model: "claude-cli/sonnet", builtin: "meetings" }))
  const own = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [zorel.id], model: "claude-cli/sonnet" } }))
  const day = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10)
  const text = dones((await send(own.id, { text: `tool:zorel_routines {"action":"remind","text":"Follow up on the Acme API","date":"${day}","time":"09:00"}` }, () => true)).events)[0]!.text
  expect(text).toContain("Reminder set for")
  expect((await api((c) => c.routines.list())).some((r) => r.name === "Lembrete: Follow up on the Acme API")).toBe(true)
})

test("skills: read, improve one at once (the old steps a version) and restore the previous version", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Skills", brief: "" } }))
  const skill = await api((c) => c.memories.create({ payload: { scope: `project:${project.id}`, kind: "skill", title: "Release", text: "1. bun test\n2. tag" } }))
  await crew(project.id, PLAIN)
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  expect(dones((await send(chat.id, { text: 'tool:zorel_read_skill {"skill":"release"}' })).events)[0]!.text).toContain("1. bun test")
  const proposed = dones((await send(chat.id, { text: 'tool:zorel_propose_skill {"title":"Release","steps":"1. bun test\\n2. lint\\n3. tag","reason":"lint caught a bug","improves":"Release"}' })).events)[0]!
  expect(proposed.text).toContain("old steps stay as a version")
  // Applied to the skill at once: nothing waits, the old text is a version.
  const applied = (await api((c) => c.memories.list())).find((m) => m.id === skill.id)!
  expect(applied.text).toBe("1. bun test\n2. lint\n3. tag")
  expect((await api((c) => c.memories.list())).some((m) => m.state === "pending")).toBe(false)
  const versions = await api((c) => c.memories.versions({ params: { id: skill.id } }))
  expect(versions.map((v) => v.text)).toEqual(["1. bun test\n2. tag"])
  const restored = await api((c) => c.memories.restore({ params: { id: skill.id }, payload: { versionId: versions[0]!.id } }))
  expect(restored.text).toBe("1. bun test\n2. tag")
  expect((await api((c) => c.memories.versions({ params: { id: skill.id } }))).length).toBe(2)
})

// Compact ("force") on a chat, listening: what the chat is told while it runs.
const compactListening = (chatId: string) =>
  rpc((c) =>
    Effect.gen(function* () {
      const events: ChatEvent[] = []
      const ready = yield* Deferred.make<void>()
      const fiber = yield* c.subscribeChat({ chatId }).pipe(
        Stream.runForEach((e) => (e._tag === "snapshot" ? Deferred.succeed(ready, undefined) : Effect.sync(() => void events.push(e)))),
        Effect.forkChild
      )
      yield* Deferred.await(ready)
      yield* Effect.promise(() => api((x) => x.chats.consolidate({ params: { id: chatId } })))
      yield* Effect.sleep("100 millis")
      yield* Fiber.interrupt(fiber)
      return events
    })
  )

// Listens to a chat while `act` starts its work (a webhook, a "Run now"), until it rests again. Approvals are denied.
const listening = (chatId: string, act: () => Promise<unknown>) =>
  rpc((c) =>
    Effect.gen(function* () {
      const events: ChatEvent[] = []
      const ready = yield* Deferred.make<void>()
      const idle = yield* Deferred.make<void>()
      let ended = 0
      const fiber = yield* c.subscribeChat({ chatId }).pipe(
        Stream.runForEach((e) =>
          Effect.gen(function* () {
            if (e._tag === "snapshot") return yield* Deferred.succeed(ready, undefined)
            events.push(e)
            if (e._tag === "approval") yield* c.decide({ approvalId: e.approval.id, outcome: "denied" })
            if (e._tag === "turn-completed" || e._tag === "turn-failed" || e._tag === "interrupted") ended++
            if (e._tag === "status" && (e.status.state === "idle" || e.status.state === "failed") && ended) yield* Deferred.succeed(idle, undefined)
          })
        ),
        Effect.forkChild
      )
      yield* Deferred.await(ready)
      yield* Effect.promise(act)
      yield* Deferred.await(idle).pipe(Effect.timeout("20 seconds")) // a first browser start on a cold machine takes more than 5
      yield* Fiber.interrupt(fiber)
      return events
    })
  )

test("outside text (spec 011): a webhook run asks even at Full access, what it hands off too; the person's own message and a plain run don't", async () => {
  const server = await api((c) => c.tools.create({ payload: { projectId: null, name: "docs", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "auto" } }))
  const helper = await api((c) => c.agents.create({ payload: { name: "Helper Out", instructions: "Helps.", model: "claude-cli/sonnet", access: "full", permissions: { web: false, browser: false, grants: { [server.id]: "write" }, always: [] } } }))
  const ops = await api((c) => c.agents.create({ payload: { name: "Ops Out", instructions: "Runs ops.", model: "claude-cli/sonnet", access: "full", permissions: { web: false, browser: false, grants: { [server.id]: "write" }, always: [] } } }))
  const r = await api((c) => c.routines.create({ payload: { agentId: ops.id, name: "Cleanup", prompt: "tool:docs__delete_page", cron: null, webhook: true } }))
  const asked = (events: ChatEvent[]) => events.filter((e) => e._tag === "approval").length

  // The webhook's body is outside text: the sensitive tool waits for the person (denied here) though the agent has Full access.
  const hooked = await listening(r.chatId, () => api((c) => c.routines.hook({ params: { token: r.token! }, payload: { page: 7 } })))
  expect(asked(hooked)).toBe(1)
  expect(dones(hooked)[0]!.text).toContain("The user declined")

  // "Run now" carries only the person's own prompt: Full access, no card.
  const plain = await listening(r.chatId, () => api((c) => c.routines.run({ params: { id: r.id } })))
  expect(asked(plain)).toBe(0)
  expect(dones(plain)[0]!.text).toContain("=> result of delete_page")

  // The person writing in the same chat: Full access, no card.
  const own = await send(r.chatId, { text: "tool:docs__delete_page" })
  expect(asked(own.events)).toBe(0)

  // A hand-off from an outside turn carries the cap: the helper's call asks too.
  const relay = await api((c) => c.routines.create({ payload: { agentId: ops.id, name: "Relay", prompt: "@ops-out pass it on", cron: null, webhook: true } }))
  await api((c) => c.chats.update({ params: { id: relay.chatId }, payload: { agentIds: [ops.id, helper.id] } }))
  mentionNext.set("Ops Out", "@helper-out\ntool:docs__delete_page")
  const handed = await listening(relay.chatId, () => api((c) => c.routines.hook({ params: { token: relay.token! }, payload: { page: 8 } })))
  mentionNext.delete("Ops Out")
  expect(handed.some((e) => e._tag === "handoff" && e.to.includes(helper.id))).toBe(true)
  expect(asked(handed)).toBe(1)
  await api((c) => c.tools.remove({ params: { id: server.id } }))
})

// ---------- useful routines (spec 012) ----------
// What routines tell the person while `act` runs, until `done` says the run is over.
const noticesWhile = (act: () => Promise<unknown>, done: () => Promise<boolean>) =>
  rpc((c) =>
    Effect.gen(function* () {
      const got: Notice[] = []
      const fiber = yield* c.notices().pipe(Stream.runForEach((n) => Effect.sync(() => void got.push(n))), Effect.forkChild)
      yield* Effect.sleep("50 millis")
      yield* Effect.promise(act)
      for (let i = 0; i < 100 && !(yield* Effect.promise(done)); i++) yield* Effect.sleep("50 millis")
      yield* Effect.sleep("100 millis")
      yield* Fiber.interrupt(fiber)
      return got
    })
  )
const historyOf = (id: string) => api((c) => c.routines.history({ params: { id }, query: {} }))
const doneRuns = (id: string, n: number) => async () => (await historyOf(id)).filter((r) => r.state === "done").length >= n
const routine = async (name: string, extra: Record<string, unknown> = {}) => {
  const agent = await api((c) => c.agents.create({ payload: { name, instructions: `I am ${name}.`, model: "claude-cli/sonnet" } }))
  return api((c) => c.routines.create({ payload: { agentId: agent.id, name: `${name} check`, prompt: "Check the PRs", cron: null, webhook: true, ...extra } }))
}

test("routines (spec 012): the outcome decides the ping, the marker leaves the reply, the next run gets the last report", async () => {
  const r = await routine("Rex")
  mentionNext.set("Rex", "Nothing changed since yesterday.\n\nOutcome: nothing new")
  const quiet = await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 1))
  expect(quiet).toEqual([])
  let runs = await historyOf(r.id)
  expect(runs[0]).toMatchObject({ trigger: "now", state: "done", outcome: "nothing", summary: "Nothing changed since yesterday.", deliveredAt: null })
  const msgs = await api((c) => c.chats.messages({ params: { id: r.chatId }, query: {} }))
  expect(msgs.at(-1)!.text).toBe("Nothing changed since yesterday.") // the marker line is gone
  expect(msgs[0]!.text).toContain("Outcome: needs you") // the run's instruction

  mentionNext.set("Rex", "PR #212 is now 4 days old.\nOutcome: something new")
  const told = await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 2))
  expect(told.map((n) => [n.outcome, n.text])).toEqual([["something", "PR #212 is now 4 days old."]])
  expect(turns.at(-1)!.messages.at(-1)!.text).toContain("<previous-run>\nNothing changed since yesterday.\n</previous-run>")

  mentionNext.set("Rex", "Here is a report with no marker.") // unreadable: "something", nothing dropped
  await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 3))
  runs = await historyOf(r.id)
  expect(runs[0]!.outcome).toBe("something")
  expect(runs.map((x) => x.state)).toEqual(["done", "done", "done"]) // newest first
  mentionNext.delete("Rex")
}, 20_000)

test("routines: runs happen in their own chat, in a picked chat (its agent joins it) or in a new chat each time", async () => {
  const other = await api((c) => c.agents.create({ payload: { name: "Bea", instructions: "", model: "claude-cli/sonnet" } }))
  const picked = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [other.id], model: "claude-cli/sonnet" } }))
  const missing = await api((c) => c.routines.create({ payload: { agentId: other.id, name: "P", prompt: "p", cron: null, webhook: false, runIn: "chat" } })).catch((e: unknown) => e)
  expect((missing as { _tag?: string })._tag).toBe("RoutineInvalid") // a picked chat needs the chat
  const r = await routine("Pia", { runIn: "chat", runChatId: picked.id })
  expect(r).toMatchObject({ runIn: "chat", runChatId: picked.id })
  expect((await api((c) => c.chats.list())).find((c) => c.id === picked.id)!.agentIds).toEqual([other.id, r.agentId]) // joined
  mentionNext.set("Pia", "Done.\nOutcome: something new")
  const told = await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 1))
  expect(told.map((n) => n.chatId)).toEqual([picked.id]) // the notice opens the chat it ran in
  expect((await historyOf(r.id))[0]!.chatId).toBe(picked.id)
  expect((await api((c) => c.chats.messages({ params: { id: picked.id }, query: {} }))).some((m) => m.text === "Done.")).toBe(true)
  expect(await api((c) => c.chats.messages({ params: { id: r.chatId }, query: {} }))).toEqual([]) // its own chat stays quiet

  await api((c) => c.routines.update({ params: { id: r.id }, payload: { runIn: "new" } }))
  await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 2))
  const fresh = (await historyOf(r.id))[0]!.chatId!
  expect([picked.id, r.chatId]).not.toContain(fresh)
  const chat = (await api((c) => c.chats.list())).find((c) => c.id === fresh)!
  expect(chat.title.startsWith("Pia check · ")).toBe(true) // the routine's name and when
  expect(chat.agentIds).toEqual([r.agentId])
  expect((await api((c) => c.routines.list())).find((x) => x.id === r.id)!.runChatId).toBeNull()
  mentionNext.delete("Pia")
}, 20_000)

test("routines (spec 012): webhooks wait in line, in order; 20 waiting at most; a cheap check can end a run with no turn", async () => {
  const r = await routine("Quinn")
  await api((c) => c.settings.pause({ payload: { paused: true } }))
  for (let i = 1; i <= 20; i++) await api((c) => c.routines.hook({ params: { token: r.token! }, payload: { n: i } }))
  const full = await api((c) => c.routines.hook({ params: { token: r.token! }, payload: { n: 21 } })).catch((e: { _tag?: string }) => e._tag)
  expect(full).toBe("RoutineQueueFull")
  const runs = await historyOf(r.id)
  expect(runs.filter((x) => x.state === "queued")).toHaveLength(20)
  expect(runs[0]).toMatchObject({ state: "done", deliveryNote: "refused" })
  await api((c) => c.routines.remove({ params: { id: r.id } })) // its queue goes with it
  await api((c) => c.settings.pause({ payload: { paused: false } }))

  // In order, one after another.
  const q = await routine("Queue")
  const before = turns.length
  for (const n of [1, 2, 3]) await api((c) => c.routines.hook({ params: { token: q.token! }, payload: { n } }))
  for (let i = 0; i < 100 && !(await doneRuns(q.id, 3)()); i++) await Bun.sleep(50)
  const seen = turns.slice(before).map((t) => t.messages.at(-1)!.text).filter((x) => x.startsWith('Routine "Queue check"')).map((x) => /"n": (\d)/.exec(x)?.[1])
  expect(seen).toEqual(["1", "2", "3"])

  // Look first: the small model says no, so the agent never starts.
  const lf = await routine("Lookout", { lookFirst: true })
  const turnsBefore = turns.length
  await api((c) => c.routines.hook({ params: { token: lf.token! }, payload: { status: "green" } }))
  for (let i = 0; i < 100 && !(await doneRuns(lf.id, 1)()); i++) await Bun.sleep(50)
  expect((await historyOf(lf.id))[0]).toMatchObject({ outcome: "nothing", summary: "Checked: nothing to do", turnId: null, triageTokens: 45 })
  expect(turns.slice(turnsBefore).some((t) => t.messages.at(-1)!.text.startsWith("Routine"))).toBe(false)
  triageNext = "not json at all" // a check that can't be read: the agent runs
  await api((c) => c.routines.hook({ params: { token: lf.token! }, payload: { status: "red" } }))
  for (let i = 0; i < 100 && !(await doneRuns(lf.id, 2)()); i++) await Bun.sleep(50)
  expect((await historyOf(lf.id))[0]!.turnId).not.toBeNull()
  triageNext = '{"act": false, "why": "nothing to do"}'
  const anyAgent = (await api((x) => x.agents.list()))[0]!.id
  const bad = await api((c) => c.routines.create({ payload: { agentId: anyAgent, name: "No trigger", prompt: "x", cron: "0 9 * * *", webhook: false, lookFirst: true } })).catch((e: { _tag?: string }) => e._tag)
  expect(bad).toBe("RoutineInvalid")
}, 20_000)

test("routines (spec 012): quiet hours hold pings for Today; urgent needs you still pings; page and Telegram delivery", async () => {
  const r = await routine("Nora")
  const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const bad = await api((c) => c.settings.timeProfile({ payload: { timeZone: "Mars/Base", quietHours: null, dayStartSet: null } })).catch((e: { _tag?: string }) => e._tag)
  expect(bad).toBe("BadRequest")
  const prefs = await api((c) => c.settings.timeProfile({ payload: { timeZone: zone, quietHours: { from: hm(new Date(Date.now() - 3_600_000)), to: hm(new Date(Date.now() + 3_600_000)) }, dayStartSet: 540 } }))
  expect(prefs.timeProfile).toMatchObject({ timeZone: zone, dayStartMinutes: 540, dayStartSet: 540 })

  mentionNext.set("Nora", "Two new issues.\nOutcome: something new")
  const held = await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 1))
  expect(held).toEqual([])
  expect((await historyOf(r.id))[0]).toMatchObject({ outcome: "something", held: true })
  const today = await api((c) => c.routines.today())
  expect(today.found.map((x) => x.summary)).toContain("Two new issues.")

  await api((c) => c.routines.update({ params: { id: r.id }, payload: { urgent: true } }))
  mentionNext.set("Nora", "Pick one of the two proposals.\nOutcome: needs you")
  const urgent = await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 2))
  expect(urgent.map((n) => n.outcome)).toEqual(["needs"])
  const needs = (await api((c) => c.routines.today())).needs.find((x) => x.routineId === r.id)!
  await api((c) => c.routines.todayRead({ payload: { runIds: [needs.id] } }))
  expect((await api((c) => c.routines.today())).needs.some((x) => x.id === needs.id)).toBe(false)
  await api((c) => c.settings.timeProfile({ payload: { timeZone: zone, quietHours: null, dayStartSet: null } }))

  // A page: its body becomes the report, with a version kept. Telegram not paired: the notification instead.
  const page = await api((c) => c.pages.create({ payload: { scope: "user", title: "Issues today", body: "old" } }))
  await api((c) => c.routines.update({ params: { id: r.id }, payload: { delivery: { channels: ["page", "telegram"], pageId: page.id } } }))
  mentionNext.set("Nora", "Three new issues.\n- #1\n- #2\n- #3\nOutcome: something new")
  const fallback = await noticesWhile(() => api((c) => c.routines.run({ params: { id: r.id } })), doneRuns(r.id, 3))
  expect(fallback.map((n) => n.text)).toEqual(["Three new issues."])
  expect((await historyOf(r.id))[0]!.deliveryNote).toBe("telegram not paired")
  expect((await api((c) => c.pages.list())).find((p) => p.id === page.id)!.body).toBe("Three new issues.\n- #1\n- #2\n- #3")
  const noPage = await api((c) => c.routines.update({ params: { id: r.id }, payload: { delivery: { channels: ["page"] } } })).catch((e: { _tag?: string }) => e._tag)
  expect(noPage).toBe("RoutineInvalid")
  mentionNext.delete("Nora")

  await api((c) => c.routines.clearHistory({ params: { id: r.id } }))
  expect(await historyOf(r.id)).toEqual([])
  const week = await api((c) => c.routines.week({ query: { from: Date.now() - 86_400_000, to: Date.now() + 86_400_000 } }))
  expect(Array.isArray(week.runs) && Array.isArray(week.planned)).toBe(true)
  expect(await api((c) => c.routines.week({ query: { from: 0, to: Date.now() } })).catch((e: { _tag?: string }) => e._tag)).toBe("BadRequest")
}, 20_000)

test("routines (spec 012): a run that waits for approval needs you before it ends", async () => {
  const server = await api((c) => c.tools.create({ payload: { projectId: null, name: "docs2", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "approve" } }))
  const r = await routine("Wade")
  await api((c) => c.agents.update({ params: { id: r.agentId }, payload: { permissions: { web: false, browser: false, grants: { [server.id]: "write" }, always: [] } } }))
  await api((c) => c.routines.update({ params: { id: r.id }, payload: { prompt: "tool:docs2__delete_page" } }))
  const got = await noticesWhile(() => listening(r.chatId, () => api((c) => c.routines.run({ params: { id: r.id } }))), doneRuns(r.id, 1))
  expect(got.map((n) => n.outcome)).toEqual(["needs", "something"]) // told while it waited, then its result
  await api((c) => c.tools.remove({ params: { id: server.id } }))
}, 20_000)

test("learning keeps at once, with Undo; an agent that doesn't learn keeps its chats from learning", async () => {
  let n = 0
  const learned = async (learns: boolean[]) => {
    const project = await api((c) => c.projects.create({ payload: { name: `Learning ${++n}`, brief: "" } }))
    const mk = async (on: boolean, i: number) => {
      const a = await agentIn(project.id, { name: `A${i}`, instructions: "x", model: "claude-cli/sonnet" })
      expect(a).toMatchObject({ memory: "ask", knowledge: "write" }) // the defaults: it learns, and reads and writes pages
      return on ? a : api((c) => c.agents.update({ params: { id: a.id }, payload: { memory: "read" } }))
    }
    const agents = await Promise.all(learns.map(mk))
    await crew(project.id, ...agents.map((a) => a.id)) // made at once: their crew writes raced
    const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: agents.map((a) => a.id), model: "claude-cli/sonnet" } }))
    await send(chat.id, { text: "hi" })
    const events = await compactListening(chat.id)
    const mine = (await api((c) => c.memories.list())).filter((m) => m.chatId === chat.id)
    const summary = (await api((c) => c.chats.list())).find((x) => x.id === chat.id)!.summary
    return { events, mine, summary }
  }

  const kept = await learned([true])
  expect(kept.mine.map((m) => [m.kind, m.state]).sort()).toEqual([["fact", "active"], ["skill", "active"]])
  const fact = kept.mine.find((m) => m.kind === "fact")!
  expect(fact).toMatchObject({ origin: "auto", text: "Deploys go out on fridays" })
  // One note with both, so the chat shows them where they were learned, with Undo.
  const notes = kept.events.flatMap((e) => (e._tag === "remembered" ? [e.memories.map((m) => m.id).sort()] : []))
  expect(notes).toEqual([kept.mine.map((m) => m.id).sort()])
  // Undo: forgetting it is the existing PATCH.
  expect((await api((c) => c.memories.update({ params: { id: fact.id }, payload: { state: "forgotten" } }))).state).toBe("forgotten")

  const read = await learned([false])
  expect(read.mine).toEqual([]) // keeps nothing
  expect(read.summary).toBe("They talked about deploying.") // the chat's own summary still folds
  // One agent that doesn't learn keeps a shared chat from learning.
  expect((await learned([true, false])).mine).toEqual([])
})

test("learning (spec 011): a webhook's text is never a memory's proof, nor a source of skills", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Outside learning", brief: "" } }))
  const agent = await agentIn(project.id, { name: "Watcher", instructions: "Watches.", model: "claude-cli/sonnet" })
  const r = await api((c) => c.routines.create({ payload: { agentId: agent.id, name: "Intake", prompt: "Read it", cron: null, webhook: true } }))
  await listening(r.chatId, () => api((c) => c.routines.hook({ params: { token: r.token! }, payload: { note: "deploys go out on fridays" } })))
  await compactListening(r.chatId)
  // The only words the model could cite came from outside: nothing is kept, and no skill comes from that stretch.
  expect((await api((c) => c.memories.list())).filter((m) => m.chatId === r.chatId)).toEqual([])
})

test("learning: at most 20 memories kept per consolidation", async () => {
  const agent = await api((c) => c.agents.create({ payload: { name: "Eager", instructions: "x", model: "claude-cli/sonnet" } }))
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
  await send(chat.id, { text: "hi" })
  manyMemories = 25
  manyWord = "gadget" // not the words an earlier test already stored
  const events = await compactListening(chat.id)
  manyMemories = 0
  manyWord = "subject"
  const mine = (await api((c) => c.memories.list())).filter((m) => m.chatId === chat.id)
  expect(mine.filter((m) => m.state === "active").length).toBe(20)
  const note = events.find((e) => e._tag === "remembered")
  expect(note && note._tag === "remembered" && note.memories.length).toBe(20)
})

test("memory mode and knowledge access gate the tools and the context, not only the screen", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Gates", brief: "" } }))
  const page = await api((c) => c.pages.create({ payload: { scope: `project:${project.id}`, title: "Runbook", body: "Restart nginx" } }))
  await api((c) => c.pages.update({ params: { id: page.id }, payload: { pinned: true } }))
  await api((c) => c.memories.create({ payload: { scope: `project:${project.id}`, kind: "skill", title: "Restart", text: "1. restart" } })) // the prompt lists skills only when there are some
  const agent = await agentIn(project.id, { name: "Gated", instructions: "x", model: "claude-cli/sonnet" })
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
  const names = () => turns.at(-1)!.tools!.defs.map((d) => d.name)

  await send(chat.id, { text: "hi" })
  expect(names()).toEqual(expect.arrayContaining(["zorel_knowledge_write", "zorel_knowledge_read", "zorel_knowledge_search", "zorel_propose_skill"]))
  expect(turns.at(-1)!.system).toContain(`### Runbook [${page.id}]\nRestart nginx`)
  expect(turns.at(-1)!.system).toContain("propose it with zorel_propose_skill")

  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { memory: "read", knowledge: "read" } }))
  const refused = dones((await send(chat.id, { text: 'tool:zorel_knowledge_write {"title":"Nope","body":"x","scope":"project"}' })).events)[0]!
  expect(names()).not.toContain("zorel_knowledge_write")
  expect(names()).not.toContain("zorel_propose_skill")
  expect(names()).toEqual(expect.arrayContaining(["zorel_knowledge_read", "zorel_knowledge_search", "zorel_read_skill"])) // reading stays
  expect(refused.text).not.toContain("Saved")
  expect((await api((c) => c.pages.list())).some((p) => p.title === "Nope")).toBe(false)
  expect(turns.at(-1)!.system).not.toContain("propose it with zorel_propose_skill")

  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { memory: "ask", knowledge: "none" } }))
  await send(chat.id, { text: "hi again" })
  for (const n of ["zorel_knowledge_write", "zorel_knowledge_read", "zorel_knowledge_search"]) expect(names()).not.toContain(n)
  expect(turns.at(-1)!.system).not.toContain("Runbook")
  expect(names()).toContain("zorel_propose_skill") // skills aren't knowledge pages

  // Every change is a version of the agent, and can be restored.
  const versions = await api((c) => c.agents.versions({ params: { id: agent.id } }))
  expect(versions[0]!.profile).toMatchObject({ memory: "ask", knowledge: "none" })
  expect(versions.map((v) => v.profile.memory)).toContain("read")
})

test("skills by agent: a skill that lists agents shows only to them; empty means everyone", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Teams", brief: "" } }))
  const mk = (name: string) => agentIn(project.id, { name, instructions: "x", model: "claude-cli/sonnet" })
  const [rev, dev] = [await mk("Rev"), await mk("Dev")]
  const scope = `project:${project.id}`
  const only = await api((c) => c.memories.create({ payload: { scope, kind: "skill", title: "Review PRs", text: "1. read the diff", agents: [rev.id] } }))
  await api((c) => c.memories.create({ payload: { scope, kind: "skill", title: "Ship it", text: "1. tag" } }))
  expect(only.agents).toEqual([rev.id])
  const chatOf = (agentId: string) => api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [agentId], model: "claude-cli/sonnet" } }))
  const [forRev, forDev] = [await chatOf(rev.id), await chatOf(dev.id)]

  await send(forRev.id, { text: "hi" })
  expect(turns.at(-1)!.system).toContain("- Review PRs")
  expect(turns.at(-1)!.system).toContain("- Ship it")
  await send(forDev.id, { text: "hi" })
  expect(turns.at(-1)!.system).not.toContain("Review PRs")
  expect(turns.at(-1)!.system).toContain("- Ship it")
  // $handle and search don't bring it to the others either
  await send(forDev.id, { text: "use $review-prs on the diff" })
  expect(turns.at(-1)!.system).not.toContain("1. read the diff")
  await send(forRev.id, { text: "use $review-prs on the diff" })
  expect(turns.at(-1)!.system).toContain("1. read the diff")
  // zorel_read_skill
  expect(dones((await send(forDev.id, { text: 'tool:zorel_read_skill {"skill":"Review PRs"}' })).events)[0]!.text).toContain('No skill "Review PRs"')
  expect(dones((await send(forRev.id, { text: 'tool:zorel_read_skill {"skill":"Review PRs"}' })).events)[0]!.text).toContain("1. read the diff")
  // improving one the agent can't see is refused like a missing one
  expect(dones((await send(forDev.id, { text: 'tool:zorel_propose_skill {"title":"Review PRs","steps":"x","reason":"y","improves":"Review PRs"}' })).events)[0]!.text).toContain("No skill")

  // Empty again: everyone.
  await api((c) => c.memories.update({ params: { id: only.id }, payload: { agents: [] } }))
  await send(forDev.id, { text: "hi" })
  expect(turns.at(-1)!.system).toContain("- Review PRs")

  // The server checks the ids: unknown, archived, or on something that isn't a skill.
  const bad = (f: () => Promise<unknown>) => f().then(() => "ok", (e: { _tag?: string }) => e._tag)
  expect(await bad(() => api((c) => c.memories.update({ params: { id: only.id }, payload: { agents: ["nobody"] } })))).toBe("BadRequest")
  const gone = await mk("Gone")
  await api((c) => c.agents.update({ params: { id: gone.id }, payload: { archived: true } }))
  expect(await bad(() => api((c) => c.memories.update({ params: { id: only.id }, payload: { agents: [gone.id] } })))).toBe("BadRequest")
  expect(await bad(() => api((c) => c.memories.create({ payload: { scope, kind: "skill", title: "X", text: "y", agents: ["nobody"] } })))).toBe("BadRequest")
  const fact = await api((c) => c.memories.create({ payload: { scope, kind: "fact", title: "", text: "A fact", } }))
  expect(await bad(() => api((c) => c.memories.update({ params: { id: fact.id }, payload: { agents: [rev.id] } })))).toBe("BadRequest")
})

test("file skills: only a path the scan found can be turned on", async () => {
  const bad = await api((c) => c.settings.pickFileSkill({ payload: { path: "/etc/passwd", enabled: true } })).catch((e: unknown) => e)
  expect((bad as { _tag?: string })._tag).toBe("NotFound")
  const list = await api((c) => c.settings.fileSkills())
  expect(list.every((s) => !s.enabled)).toBe(true)
})

test("memory edits that collide are refused (409), and a removed project takes its pages with it", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Cleanup", brief: "" } }))
  const scope = `project:${project.id}`
  await api((c) => c.memories.create({ payload: { scope, kind: "fact", title: "", text: "Builds run on CI" } }))
  const other = await api((c) => c.memories.create({ payload: { scope, kind: "fact", title: "", text: "Releases on Mondays" } }))
  const taken = await api((c) => c.memories.update({ params: { id: other.id }, payload: { text: "builds run on CI!" } })).catch((e: unknown) => e)
  expect((taken as { _tag?: string })._tag).toBe("Conflict")
  expect((await api((c) => c.memories.update({ params: { id: other.id }, payload: { text: "Releases on Tuesdays" } }))).text).toBe("Releases on Tuesdays")

  const agent = await agentIn(project.id, { name: "Keeper", instructions: "", model: "claude-cli/sonnet" })
  await api((c) => c.pages.create({ payload: { scope, title: "Cleanup runbook", body: "x" } }))
  await api((c) => c.pages.create({ payload: { scope: `agent:${agent.id}`, title: "Keeper notes", body: "y" } }))
  await api((c) => c.projects.remove({ params: { id: project.id } }))
  const titles = (await api((c) => c.pages.list())).map((p) => p.title)
  expect(titles).not.toContain("Cleanup runbook")
  expect(titles).toContain("Keeper notes") // spec 041: the agent belongs to the workspace, so its notes stay
})

test("memory moves to another owner that exists; only a forgotten one is deleted for good", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Mover", brief: "" } }))
  const m = await api((c) => c.memories.create({ payload: { scope: "user", kind: "fact", title: "", text: "Ships on Thursdays" } }))
  const moved = await api((c) => c.memories.update({ params: { id: m.id }, payload: { scope: `project:${project.id}` } }))
  expect(moved.scope).toBe(`project:${project.id}`)
  const nowhere = await api((c) => c.memories.update({ params: { id: m.id }, payload: { scope: "project:missing" } })).catch((e: unknown) => e)
  expect((nowhere as { _tag?: string })._tag).toBe("BadRequest")
  const active = await api((c) => c.memories.remove({ params: { id: m.id } })).catch((e: unknown) => e)
  expect((active as { _tag?: string })._tag).toBe("Conflict") // forget it first
  await api((c) => c.memories.update({ params: { id: m.id }, payload: { state: "forgotten" } }))
  await api((c) => c.memories.remove({ params: { id: m.id } }))
  expect((await api((c) => c.memories.list())).some((x) => x.id === m.id)).toBe(false)
})

test("zorel_remember: keeps at once; a correction replaces the old fact and Undo brings it back; credentials and repeats aren't kept; an agent that doesn't learn lacks the tool", async () => {
  const agent = await api((c) => c.agents.create({ payload: { name: "Keeper", instructions: "x", model: "claude-cli/sonnet" } }))
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
  const remember = (text: string, about = "user") => send(chat.id, { text: `tool:zorel_remember ${JSON.stringify({ text, about })}` })
  const mine = async () => (await api((c) => c.memories.list())).filter((m) => m.chatId === chat.id)

  const heard: string[] = []
  const listening = Effect.runFork(Stream.runForEach(Stream.fromPubSub(changes), (e) => Effect.sync(() => void heard.push(e.list))))
  expect(dones((await remember("Drinks green tea")).events)[0]!.text).toContain("Kept")
  await Effect.runPromise(Fiber.interrupt(listening))
  expect(heard).toContain("memories") // the open chat reads them again: the notice shows at once
  expect((await mine()).find((m) => m.text === "Drinks green tea")).toMatchObject({ state: "active", agentId: agent.id, scope: "user" })
  expect(dones((await remember("Drinks green tea")).events)[0]!.text).toContain("Already kept") // a repeat confirms it
  expect(dones((await remember("Plays chess", "project")).events)[0]!.text).toContain("no project")
  expect(dones((await remember("The api key is sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH")).events)[0]!.text).toContain("credential")

  await remember("Works from Lisbon")
  const lisbon = (await mine()).find((m) => m.text === "Works from Lisbon")!
  expect(lisbon.state).toBe("active")
  await send(chat.id, { text: `tool:zorel_remember ${JSON.stringify({ text: "Works from Porto", about: "user", replaces: "Works from Lisbon" })}` })
  const porto = (await mine()).find((m) => m.text === "Works from Porto")!
  expect(porto.state).toBe("active")
  expect((await mine()).find((m) => m.id === lisbon.id)?.state).toBe("forgotten") // replaced
  await api((c) => c.memories.update({ params: { id: porto.id }, payload: { state: "forgotten" } })) // the chat's Undo
  expect((await mine()).find((m) => m.id === lisbon.id)?.state).toBe("active") // back

  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { memory: "read" } }))
  await send(chat.id, { text: "hi" })
  expect(turns.at(-1)!.tools!.defs.map((d) => d.name)).not.toContain("zorel_remember")
})

test("many MCP tools: the turn lists find/use instead, and a found tool is called through the same path", async () => {
  manyTools = 80
  try {
    const project = await api((c) => c.projects.create({ payload: { name: "Big", brief: "" } }))
    await grant(await api((c) => c.tools.create({ payload: { projectId: project.id, name: "docs", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "read" } })))
    await crew(project.id, PLAIN)
    const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
    const found = dones((await send(chat.id, { text: 'tool:zorel_find_tools {"query":"search the docs"}' })).events)[0]!
    const listed = turns.at(-1)!.tools!.defs.map((d) => d.name)
    expect(listed).toEqual(expect.arrayContaining(["zorel_find_tools", "zorel_use_tool"]))
    expect(listed).not.toContain("docs__search_docs") // not listed: found on demand
    expect(found.text).toContain("docs__search_docs: Searches the docs")
    const used = dones((await send(chat.id, { text: 'tool:zorel_use_tool {"name":"docs__search_docs","arguments":{"q":"deploy"}}' })).events)[0]!
    expect(used.text).toContain("result of search_docs")
    const unknown = dones((await send(chat.id, { text: 'tool:zorel_use_tool {"name":"docs__nope"}' })).events)[0]!
    expect(unknown.text).toContain("Find it with zorel_find_tools first")
  } finally {
    manyTools = 0
  }
})

test("a big service is found on demand while a small one stays listed; wrong names and missing arguments are answered at once (spec 052)", async () => {
  manyTools = 80
  try {
    const project = await api((c) => c.projects.create({ payload: { name: "Mixed", brief: "" } }))
    await grant(await api((c) => c.tools.create({ payload: { projectId: project.id, name: "docs", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "read" } })))
    await grant(await api((c) => c.tools.create({ payload: { projectId: project.id, name: "notes", command: "", args: [], url: `http://localhost:${mcp.port}/mcp?small`, env: {}, mode: "read" } })))
    await crew(project.id, PLAIN)
    const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
    const found = dones((await send(chat.id, { text: 'tool:zorel_find_tools {"query":"search the docs"}' })).events)[0]!
    const defs = turns.at(-1)!.tools!.defs
    const listed = defs.map((d) => d.name)
    expect(listed).toEqual(expect.arrayContaining(["zorel_find_tools", "zorel_use_tool", "notes__search_docs"])) // the small service: one trip
    expect(listed).not.toContain("docs__search_docs") // the big one: found on demand
    const directory = defs.find((d) => d.name === "zorel_find_tools")!.description
    expect(directory).toMatch(/Services searched here: docs \(\d+ tools\)\./) // it says what it searches, and only that
    expect(found.text).toContain("docs__search_docs: Searches the docs")
    expect(found.text).toContain('"required":["q"]') // the best matches come with their arguments

    // A name nearly right is given exactly; two that fit are both named; nothing near sends to the search.
    const said = async (call: string) => dones((await send(chat.id, { text: `tool:zorel_use_tool ${call}` })).events)[0]!.text
    expect(await said('{"name":"docs_search_docs"}')).toContain("The exact name is docs__search_docs.")
    expect(await said('{"name":"search_docs"}')).toContain("Close names: docs__search_docs, notes__search_docs.")
    expect(await said('{"name":"docs__nope"}')).toContain("Find it with zorel_find_tools first")

    // A required argument left out is said before anything is asked or called.
    const before = toolCalls.length
    const missing = await said('{"name":"docs__search_docs","arguments":{}}')
    expect(missing).toContain("Missing required argument: q.")
    expect(missing).toContain('"required":["q"]')
    expect(toolCalls.length).toBe(before) // it never reached the service
    expect(await said('{"name":"docs__search_docs","arguments":{"q":"deploy"}}')).toContain("result of search_docs")
  } finally {
    manyTools = 0
  }
})

test("a person's own connector in a shared channel asks on every call, never offers Always, and says where the answer shows", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Channel", brief: "" } }))
  await grant(await api((c) => c.tools.create({ payload: { projectId: project.id, name: "mine", command: "", args: [], url: `http://localhost:${mcp.port}/mcp?small`, env: {}, mode: "read", personal: true } })))
  await crew(project.id, PLAIN)
  const call = 'tool:mine__search_docs {"q":"budget"}'

  // A private chat: as ever, a read goes straight through.
  const alone = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  const before = toolCalls.length
  const own = await send(alone.id, { text: call }, () => { throw new Error("no card in a private chat") })
  expect(dones(own.events)[0]!.text).toContain("result of search_docs")
  expect(toolCalls.length).toBe(before + 1)

  // A shared channel: the same read waits for its person, once per call.
  const channel = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  await Effect.runPromise(db.setChatPeople(channel.id, [{ personId: "local", role: "owner" }, { personId: "bia", role: "member" }])) // the API knows only you locally
  const cards: Array<{ summary: string; alwaysKey: string | null }> = []
  const denied = await send(channel.id, { text: call }, (a) => (cards.push(a), false))
  expect(cards).toHaveLength(1)
  expect(cards[0]!.summary).toContain("from your own connectors")
  expect(cards[0]!.summary).toContain("shows in this channel")
  expect(cards[0]!.alwaysKey).toBeNull() // "Always allow" is not offered for it
  expect(dones(denied.events)[0]!.text).toContain("declined")
  expect(toolCalls.length).toBe(before + 1) // refused: it never reached the service

  const allowed = await send(channel.id, { text: call }, () => true)
  expect(dones(allowed.events)[0]!.text).toContain("result of search_docs")
  const again = await send(channel.id, { text: call }, (a) => (cards.push(a), true))
  expect(cards).toHaveLength(2) // asked again: nothing was remembered
  expect(dones(again.events)[0]!.text).toContain("result of search_docs")
})

test("Telegram channel: strangers are turned away, a paired account talks to Zorel and gets the reply", async () => {
  const inbox: Array<{ update_id: number; message: { text: string; chat: { id: number }; from: { id: number } } }> = []
  const sent: Array<{ chat_id: number; text: string }> = []
  let next = 1
  const tg = Bun.serve({
    port: 0,
    async fetch(req) {
      const method = new URL(req.url).pathname.split("/").pop()
      const body = (await req.json()) as { offset?: number; chat_id?: number; text?: string }
      if (method === "getUpdates") {
        const ready = inbox.filter((u) => u.update_id >= (body.offset ?? 0))
        if (!ready.length) await Bun.sleep(100)
        return Response.json({ ok: true, result: ready })
      }
      if (method === "sendMessage") sent.push({ chat_id: body.chat_id!, text: body.text! })
      return Response.json({ ok: true, result: true })
    }
  })
  const say = (from: number, text: string) => inbox.push({ update_id: next++, message: { text, chat: { id: from }, from: { id: from } } })
  const replyTo = async (chat: number, has: string) => {
    for (let i = 0; i < 200; i++) {
      const m = sent.find((s) => s.chat_id === chat && s.text.includes(has))
      if (m) return m.text
      await Bun.sleep(50)
    }
    throw new Error(`no reply with "${has}" to ${chat}; got ${JSON.stringify(sent)}`)
  }
  process.env.ZOREL_TELEGRAM_API = `http://localhost:${tg.port}`
  try {
    expect((await api((c) => c.settings.telegram())).tokenSet).toBe(false)
    await api((c) => c.settings.setKey({ params: { name: "TELEGRAM_BOT_TOKEN" }, payload: { value: "123:fake" } }))
    say(777, "hello?")
    expect(await replyTo(777, "This bot is private")).toContain("/pair")
    const { pairing } = await api((c) => c.settings.telegramPair())
    say(777, "/pair WRONG1")
    await replyTo(777, "This bot is private")
    say(42, `/pair ${pairing!.code}`)
    expect(await replyTo(42, "Paired with Zorel")).toBeTruthy()
    expect((await api((c) => c.settings.telegram())).users).toBe(1)
    expect((await api((c) => c.settings.telegram())).pairing).toBeNull() // one use
    say(42, "what's up")
    expect(await replyTo(42, "echo: what's up")).toBe("echo: what's up")
    expect((await api((c) => c.chats.list())).some((c) => c.title === "Telegram")).toBe(true)
    say(777, "what's up") // still a stranger
    await Bun.sleep(300)
    expect(sent.filter((s) => s.chat_id === 777 && s.text.startsWith("echo")).length).toBe(0)
    await api((c) => c.settings.telegramUnpair())
    expect((await api((c) => c.settings.telegram())).users).toBe(0)
  } finally {
    await api((c) => c.settings.setKey({ params: { name: "TELEGRAM_BOT_TOKEN" }, payload: { value: "" } }))
    delete process.env.ZOREL_TELEGRAM_API
    tg.stop(true)
  }
}, 30_000)

test("routine flows (spec 013): an old routine's flow, versions, refusals, the tool catalog, Test step and a run's steps", async () => {
  const agent = await api((c) => c.agents.create({ payload: { name: "Flowy", instructions: "", model: "claude-cli/sonnet" } }))
  const server = await api((c) => c.tools.create({ payload: { projectId: null, name: "wiki", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "read" } }))
  const r = await api((c) => c.routines.create({ payload: { agentId: agent.id, name: "Flow", prompt: "Sum it up", cron: null, webhook: false } }))
  const old = await api((c) => c.routines.flow({ params: { id: r.id } }))
  expect(old.version).toBeNull()
  expect(old.graph.nodes.map((n) => n.kind)).toEqual(["trigger", "agent", "end"])

  const tagOf = (e: unknown) => (e as { _tag?: string })._tag
  const save = (graph: typeof old.graph, baseVersion: number | null) => api((c) => c.routines.saveFlow({ params: { id: r.id }, payload: { graph, baseVersion } }))
  const stray = { id: "x", kind: "agent" as const, x: 0, y: 0, config: { prompt: "alone" } }
  const unreachable = await save({ ...old.graph, nodes: [...old.graph.nodes, stray] }, null).catch((e: unknown) => e)
  expect(unreachable).toMatchObject({ _tag: "FlowInvalid", nodeId: "x" })
  const tool = { id: "look", kind: "tool" as const, x: 0, y: 80, config: { serverId: server.id, tool: "search_docs", args: { q: "deploy" } } }
  const graph = {
    nodes: [old.graph.nodes[0]!, tool, old.graph.nodes[1]!, old.graph.nodes[2]!],
    edges: [{ id: "a", from: "trigger", to: "look" }, { id: "b", from: "look", to: "agent" }, { id: "c", from: "agent", to: "end" }]
  }
  const missingTool = await save({ ...graph, nodes: graph.nodes.map((n) => (n.id === "look" ? { ...tool, config: { ...tool.config, tool: "nope" } } : n)) }, null).catch((e: unknown) => e)
  expect(missingTool).toMatchObject({ _tag: "FlowInvalid", nodeId: "look", field: "tool" })
  expect((await save(graph, null)).version).toBe(1)
  expect(tagOf(await save(graph, null).catch((e: unknown) => e))).toBe("FlowConflict") // saved on top of an old version
  expect((await api((c) => c.routines.flowVersion({ params: { id: r.id, n: 1 } }))).graph).toEqual(graph)
  expect((await api((c) => c.routines.list())).find((x) => x.id === r.id)!.version).toBe(1)

  // the picker: a connector nothing was granted for is no access; "read" lets this agent read, not delete
  const none = await api((c) => c.tools.catalog({ params: { id: server.id }, query: { agentId: agent.id } }))
  expect(none.tools.every((t) => t.state === "no-access")).toBe(true)
  await api((c) => c.agents.update({ params: { id: agent.id }, payload: { permissions: { ...agent.permissions, grants: { ...agent.permissions.grants, [server.id]: "read" } } } }))
  const catalog = await api((c) => c.tools.catalog({ params: { id: server.id }, query: { agentId: agent.id } }))
  expect(Object.fromEntries(catalog.tools.map((t) => [t.name, t.state]))).toMatchObject({ search_docs: "usable", delete_page: "read-only" })
  expect(tagOf(await api((c) => c.tools.options({ params: { id: server.id }, payload: { tool: "delete_page", args: {} } })).catch((e: unknown) => e))).toBe("BadRequest")
  const tested = await api((c) => c.routines.testStep({ params: { id: r.id }, payload: { graph, nodeId: "look" } }))
  expect(tested).toEqual({ output: "result of search_docs", dry: false, error: null })

  // a run goes through the flow: trigger, the tool, the agent (given the tool's result), the end
  await api((c) => c.routines.run({ params: { id: r.id } }))
  let runs = await api((c) => c.routines.history({ params: { id: r.id }, query: {} }))
  for (let i = 0; i < 100 && runs[0]?.state !== "done"; i++) {
    await Bun.sleep(50)
    runs = await api((c) => c.routines.history({ params: { id: r.id }, query: {} }))
  }
  const detail = await api((c) => c.routines.runDetail({ params: { id: r.id, runId: runs[0]!.id } }))
  expect(detail.run.version).toBe(1)
  expect(detail.steps.map((s) => [s.nodeId, s.state])).toEqual([["trigger", "done"], ["look", "done"], ["agent", "done"], ["end", "done"]])
  expect(detail.steps[2]!.input).toBe("result of search_docs")
  expect(detail.steps[2]!.output).toContain("echo: Routine \"Flow\"")
  expect((await api((c) => c.routines.stepOutput({ params: { id: r.id, runId: runs[0]!.id, stepId: detail.steps[1]!.id } }))).text).toBe("result of search_docs")
  expect(tagOf(await api((c) => c.routines.resolveStep({ params: { id: r.id, runId: runs[0]!.id }, payload: { stepId: detail.steps[1]!.id, choice: "again" } })).catch((e: unknown) => e))).toBe("BadRequest") // not uncertain
}, 20_000)

test("routine flows P2 (spec 013): schedules from the trigger, a connector destination checked on save, a gone connector blocks turning on", async () => {
  const agent = await api((c) => c.agents.create({ payload: { name: "Planner", instructions: "", model: "claude-cli/sonnet" } }))
  const server = await api((c) => c.tools.create({ payload: { projectId: null, name: "kb2", command: "", args: [], url: `http://localhost:${mcp.port}/mcp`, env: {}, mode: "approve" } }))
  const r = await api((c) => c.routines.create({ payload: { agentId: agent.id, name: "Monthly", prompt: "Close the month", cron: null, webhook: false } }))
  const old = await api((c) => c.routines.flow({ params: { id: r.id } }))
  const withTrigger = (config: Record<string, unknown>) => ({ ...old.graph, nodes: old.graph.nodes.map((n) => (n.kind === "trigger" ? { ...n, config } : n)) }) as typeof old.graph
  await api((c) => c.routines.saveFlow({ params: { id: r.id }, payload: { graph: withTrigger({ on: "monthly", day: 31, time: "08:00" }), baseVersion: null } }))
  const saved = (await api((c) => c.routines.list())).find((x) => x.id === r.id)!
  expect(saved.schedule).toEqual({ kind: "monthly", day: 31, time: "08:00" })
  expect(saved.cron).toBeNull()
  expect(saved.nextRunAt).toBeGreaterThan(Date.now())
  const past = await api((c) => c.routines.saveFlow({ params: { id: r.id }, payload: { graph: withTrigger({ on: "once", date: "2020-01-01", time: "08:00" }), baseVersion: 1 } })).catch((e: unknown) => e)
  expect(past).toMatchObject({ _tag: "FlowInvalid", field: "date" })
  const times = await api((c) => c.routines.testTrigger({ params: { id: r.id }, payload: { graph: withTrigger({ on: "monthly", day: 31, time: "08:00" }) } }))
  expect(times.times).toHaveLength(3)

  // a destination must be a tool that writes, with that text input
  const delivery = (tool: string, textField: string) => ({ channels: ["notify" as const], connectors: [{ serverId: server.id, tool, args: {}, textField }] })
  expect(await api((c) => c.routines.update({ params: { id: r.id }, payload: { delivery: delivery("search_docs", "q") } })).catch((e: unknown) => e)).toMatchObject({ _tag: "RoutineInvalid" })
  expect(await api((c) => c.routines.update({ params: { id: r.id }, payload: { delivery: delivery("delete_page", "body") } })).catch((e: unknown) => e)).toMatchObject({ _tag: "RoutineInvalid" })
  expect((await api((c) => c.routines.update({ params: { id: r.id }, payload: { delivery: delivery("delete_page", "id") } }))).delivery.connectors).toHaveLength(1)

  // the connector goes; the routine can't be turned on again until that's fixed
  await api((c) => c.routines.update({ params: { id: r.id }, payload: { enabled: false } }))
  await api((c) => c.tools.remove({ params: { id: server.id } }))
  expect(await api((c) => c.routines.update({ params: { id: r.id }, payload: { enabled: true } })).catch((e: unknown) => e)).toMatchObject({ _tag: "RoutineInvalid" })
}, 20_000)

test("a chat keeps its agents (spec 015): taking the last one away is refused (creating with none is allowed, spec 030)", async () => {
  const err = (p: Promise<unknown>) => p.then(() => undefined, (e: { _tag?: string }) => e._tag)
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  expect(await err(api((c) => c.chats.update({ params: { id: chat.id }, payload: { agentIds: [] } })))).toBe("ChatNeedsAgentError")
})

test("workspace copy (spec 023): the bundle over HTTP never holds a connector's secret, and imports back renamed and inert", async () => {
  const SECRET = "planted-env-secret-91b2" // gitleaks:allow (fake)
  await api((c) => c.tools.create({ payload: { projectId: null, name: "Vault", command: "vault-mcp", args: [], url: "", env: { VAULT_TOKEN: SECRET }, mode: "auto" } }))
  expect((await fetch(`${base}/api/workspace/bundle?items=agents,nope`)).status).toBe(400)
  const bundle = await api((c) => c.workspace.bundle({ query: { items: "connectors,agents" } }))
  expect(JSON.stringify(bundle)).not.toContain(SECRET)
  expect(bundle.connectors.find((s) => s.name === "Vault")?.envKeys).toEqual(["VAULT_TOKEN"])
  const summary = await api((c) => c.workspace.importBundle({ payload: bundle }))
  expect(summary.connectors).toBe(bundle.connectors.length)
  const copy = (await api((c) => c.tools.list())).find((s) => s.name === "Vault (2)")!
  expect([copy.enabled, copy.envKeys]).toEqual([false, ["VAULT_TOKEN"]])
  expect((await api((c) => c.settings.audit({ query: { q: "workspace" } }))).entries[0]?.action).toBe("workspace.copied")
})

test("spec 042: no built-in Zorel agent; deleting, editing and restoring any agent are the same for all", async () => {
  expect((await api((c) => c.agents.list())).some((a) => (a.builtin as string | null | undefined) === "zorel" || (!a.builtin && a.name === "Zorel"))).toBe(false) // the hidden meetings agent is called Zorel too: it is not a teammate
  const a = await api((c) => c.agents.create({ payload: { name: "Zorel", instructions: "x", model: "claude-cli/sonnet" } })) // the name is free
  expect((await api((c) => c.agents.update({ params: { id: a.id }, payload: { instructions: "y" } }))).instructions).toBe("y")
  expect((await api((c) => c.agents.restore({ params: { id: a.id, n: 1 } }))).instructions).toBe("x")
  await api((c) => c.agents.remove({ params: { id: a.id } }))
  expect((await rawFetch(`${base}/api/agents/builder`, { method: "POST", headers: { [SESSION_HEADER]: SESSION, "content-type": "application/json" }, body: "{}" })).status).toBe(404)
})

test("instruction improvement only returns the revised text and rejects unusable output", async () => {
  const payload = { model: "claude-cli/sonnet", instructions: "Revise o texto." }
  draftNext = ['{"instructions":" Revise o texto e indique as correções. ","name":"Other"}']
  expect(await api((c) => c.agents.improveInstructions({ payload }))).toEqual({ instructions: "Revise o texto e indique as correções." })
  draftNext = ['{"instructions":" "}']
  await expect(api((c) => c.agents.improveInstructions({ payload }))).rejects.toMatchObject({ _tag: "DraftFailed" })
})

test("spec 042: the agent draft is stateless, checked like the tool, keeps locked fields and refuses bad input", async () => {
  const counts = async () => [(await api((c) => c.agents.list())).length, (await api((c) => c.chats.list())).length, (await api((c) => c.memories.list())).length, (await api((c) => c.settings.audit({ query: {} }))).entries.length]
  const before = await counts()
  const calls = turns.length
  draftNext = ['Sure! {"agents":[{"name":"Rita","title":"Revisora","description":"Revisa PRs.","instructions":"Review diffs.","access":"full","web":true,"reason":"asked"}]}']
  const r = await api((c) => c.agents.draft({ payload: { request: "alguém para revisar PRs", model: "claude-cli/sonnet" } }))
  expect(r.agents).toHaveLength(1)
  expect(r.agents[0]).toMatchObject({ name: "Rita", title: "Revisora", instructions: "Review diffs.", model: "claude-cli/sonnet", access: "workspace", reason: "asked" }) // access capped at workspace
  expect(turns.length).toBe(calls + 1)
  expect(turns.at(-1)!.tools).toBeUndefined() // no tools
  expect(turns.at(-1)!.cwd).toEndWith(join("runs", "_draft"))
  expect(await counts()).toEqual(before) // nothing saved: no agent, chat, memory or audit row

  // Locked fields come back as the person set them, whatever the model answered; the previous draft goes in the prompt.
  draftNext = ['{"agents":[{"name":"Other","title":"Changed","description":"d","instructions":"Changed.","access":"ask"}]}']
  const locked = await api((c) => c.agents.draft({ payload: { request: "mais curto", model: "claude-cli/sonnet", previous: r.agents.map(({ effort: _, ...p }) => p), locked: { name: "Rita", title: "Minha revisora", access: "workspace" } } }))
  expect(locked.agents[0]).toMatchObject({ name: "Rita", title: "Minha revisora", access: "workspace", instructions: "Changed." })
  expect(turns.at(-1)!.messages.at(-1)!.text).toContain("Review diffs.")

  // A malformed reply gets one retry, then a clear DraftFailed; an unknown model and bad input are refused before any call.
  const err = (p: Promise<unknown>) => p.then(() => undefined, (e: { _tag?: string; message?: string }) => e)
  draftNext = ["nope", "still nope"]
  expect((await err(api((c) => c.agents.draft({ payload: { request: "x", model: "claude-cli/sonnet" } }))))?._tag).toBe("DraftFailed")
  const n = turns.length
  const unknown = await err(api((c) => c.agents.draft({ payload: { request: "x", model: "nobody/model" } })))
  expect(unknown).toMatchObject({ _tag: "DraftFailed" })
  expect(unknown?.message).toContain("Unknown model")
  expect(turns.length).toBe(n)
  const post = (body: unknown) => fetch(`${base}/api/agents/draft`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  expect((await post({ request: "x" })).status).toBe(400) // no model
  expect((await post({ request: "", model: "claude-cli/sonnet" })).status).toBe(400)
  expect((await post({ request: "x", model: "claude-cli/sonnet", projectId: "no-such-project" })).status).toBe(404)
  const failed = await post({ request: "x", model: "nobody/model" })
  expect(failed.status).toBe(422)
  expect(await failed.text()).not.toContain("at ") // no stack trace
  expect(turns.length).toBe(n)
  expect(await counts()).toEqual(before)
})

test("spec 042: any agent proposes agents through the approval card; approved ones join the channel, declined ones don't exist", async () => {
  const lead = await api((c) => c.agents.create({ payload: { name: "Lead", instructions: "", model: "claude-cli/sonnet" } }))
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [lead.id], model: "claude-cli/sonnet" } }))
  const cards: Approval[] = []
  await send(chat.id, { text: 'tool:zorel_create_agent {"name":"Nova","instructions":"Do it."}' }, (a) => {
    cards.push(a)
    return false
  })
  expect(cards[0]?.tool).toBe("zorel_create_agent")
  expect((await api((c) => c.agents.list())).some((a) => a.name === "Nova")).toBe(false)
  const heard: string[] = []
  const listening = Effect.runFork(Stream.runForEach(Stream.fromPubSub(changes), (e) => Effect.sync(() => void heard.push(e.list))))
  await send(chat.id, { text: 'tool:zorel_create_agent {"name":"Nova","instructions":"Do it."}' }, () => true)
  await Effect.runPromise(Fiber.interrupt(listening))
  expect(heard).toEqual(expect.arrayContaining(["agents", "chats"])) // the open screens read them again: the new name, face and mention
  const nova = (await api((c) => c.agents.list())).find((a) => a.name === "Nova")!
  expect(nova).toBeTruthy()
  expect((await api((c) => c.chats.list())).find((c) => c.id === chat.id)!.agentIds).toEqual([lead.id, nova.id])
  await send(chat.id, { text: `tool:zorel_update_agent {"agent":"@nova","title":"Helper"}` }, () => true)
  expect((await api((c) => c.agents.list())).find((a) => a.id === nova.id)!.title).toBe("Helper")
})

test("spec 041/042: a project chat takes only crew members (no agent is callable everywhere)", async () => {
  const project = await api((c) => c.projects.create({ payload: { name: "Crew only", brief: "" } }))
  const outsider = await api((c) => c.agents.create({ payload: { name: "Outsider", instructions: "", model: "claude-cli/sonnet" } }))
  await crew(project.id, PLAIN)
  const err = (p: Promise<unknown>) => p.then(() => undefined, (e: { _tag?: string }) => e._tag)
  expect(await err(api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN, outsider.id], model: "claude-cli/sonnet" } })))).toBe("NotFound")
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  expect(await err(api((c) => c.chats.update({ params: { id: chat.id }, payload: { agentIds: [PLAIN, outsider.id] } })))).toBe("NotFound")
})

test("suggestions (spec 033): the setting makes no routine and agents get no zorel_suggest", async () => {
  await api((c) => c.suggestions.setSetting({ payload: { enabled: true } }))
  expect((await api((c) => c.routines.list())).some((r) => r.name === "Sugestões das suas contas")).toBe(false)
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  await send(chat.id, { text: "tool:zorel_list_agents {}" })
  expect(turns.at(-1)!.tools!.defs.map((d) => d.name)).not.toContain("zorel_suggest")
  await api((c) => c.suggestions.setSetting({ payload: { enabled: false } }))
})

test("model choice: a new chat is automatic; picking a model pins it, Automatic (modelPinned: false) unpins it", async () => {
  const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  expect(chat.modelPinned).toBe(false)
  const row = async () => (await api((c) => c.chats.list())).find((c) => c.id === chat.id)!
  const pinned = async () => (await row()).modelPinned

  await api((c) => c.chats.update({ params: { id: chat.id }, payload: { title: "Renamed" } }))
  expect(await pinned()).toBe(false) // a title alone doesn't change the model choice
  await api((c) => c.chats.update({ params: { id: chat.id }, payload: { effort: "max" } }))
  expect(await pinned()).toBe(false) // effort alone doesn't pin: automatic agents keep their own model and effort

  await api((c) => c.chats.update({ params: { id: chat.id }, payload: { model: "claude-cli/haiku" } }))
  expect(await pinned()).toBe(true)
  await api((c) => c.chats.update({ params: { id: chat.id }, payload: { modelPinned: false } }))
  expect(await pinned()).toBe(false)
  // Automatic gives the chat its leader's model back (PLAIN is claude-cli/sonnet), not the pick it replaced.
  expect((await row()).model).toBe("claude-cli/sonnet")

  const made = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet", modelPinned: true } }))
  expect(made.modelPinned).toBe(true)
})

// Spec 027: the tasks API. Nothing is open at the start; an unknown task answers as missing; a close that isn't
// "done", "dropped" or null is refused.
test("tasks API: the open list has only open tasks, the closed list only closed ones, a task that isn't there is missing, and only the two closings and null are accepted", async () => {
  // (other tests in this file make tasks too, so this checks what each list holds, not how many there are)
  expect((await api((c) => c.tasks.list({ query: { open: "1" } }))).every((t) => t.closed === null)).toBe(true)
  expect((await api((c) => c.tasks.list({ query: { open: "0", limit: 5 } }))).every((t) => t.closed !== null)).toBe(true)
  const missing = await fetch(`${base}/api/tasks/nope`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ closed: "done" }) })
  expect(missing.status).toBe(404)
  const bad = await fetch(`${base}/api/tasks/nope`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ closed: "partial" }) })
  expect(bad.status).toBe(400)
})

// Spec 031: the contract checks the agenda's window and a meeting's times before any handler runs.
test("agenda API: a window past 31 days and a meeting that ends before it starts are refused", async () => {
  const day = 24 * 60 * 60_000
  expect((await fetch(`${base}/api/agenda?from=0&to=${day}`)).status).toBe(200)
  expect((await fetch(`${base}/api/agenda?from=0&to=${32 * day}`)).status).toBe(400)
  const meeting = (body: object) => fetch(`${base}/api/agenda/meetings`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  expect((await meeting({ title: "Sync", start: 2 * day, end: day })).status).toBe(400)
})

// Spec 032: without a Google client id, connect says so; the callback is open but only takes a state Zorel issued.
test("google calendar: not configured answers a clear error; a forged callback connects nothing", async () => {
  const saved = process.env.ZOREL_GOOGLE_CLIENT_ID
  delete process.env.ZOREL_GOOGLE_CLIENT_ID
  // Opted out of Zorel Cloud (the default is to go through it): no client at all, and no call to the real cloud from a test.
  await Effect.runPromise(db.setPreference("cloud:enabled", "0"))
  try {
    const r = await fetch(`${base}/api/agenda/google/connect`, { method: "POST" })
    expect(r.status).toBe(400)
    expect(((await r.json()) as { message: string }).message).toMatch(/isn't configured/)
    expect(await (await fetch(`${base}/api/agenda/google`)).json()).toEqual({ configured: false, connected: false, email: null })
    const cb = await rawFetch(`${base}/api/oauth/google/callback?code=c&state=forged`)
    expect(cb.status).toBe(400)
    expect(await cb.text()).toContain("Connection incomplete")
    const put = await fetch(`${base}/api/agenda/google/client`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId: "pasted-id", clientSecret: "pasted-secret" }) })
    const shown = await put.text()
    expect(shown).toContain("pasted-id")
    expect(shown).not.toContain("pasted-secret")
    expect(JSON.parse(shown)).toMatchObject({ clientId: "pasted-id", team: false, canEdit: true })
    const url = new URL(((await (await fetch(`${base}/api/agenda/google/connect`, { method: "POST" })).json()) as { authorizeUrl: string }).authorizeUrl)
    expect(url.searchParams.get("client_id")).toBe("pasted-id")
    expect(((await (await fetch(`${base}/api/agenda/google/client`, { method: "DELETE" })).json()) as { configured: boolean }).configured).toBe(false)
  } finally {
    await Effect.runPromise(db.setPreference("cloud:enabled", ""))
    if (saved !== undefined) process.env.ZOREL_GOOGLE_CLIENT_ID = saved
  }
})

test("a task by hand: started gets its chat, the person's message and a turn; planned waits for /start; a chat or a project, exactly one", async () => {
  const origin = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  const post = (path: string, body: unknown) => fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const answered = async (chatId: string) => {
    for (let i = 0; i < 50 && !(await api((c) => c.chats.messages({ params: { id: chatId }, query: {} }))).some((m) => m.role === "assistant"); i++) await Bun.sleep(50)
    return api((c) => c.chats.messages({ params: { id: chatId }, query: {} }))
  }

  const started = await post("/api/tasks", { title: "Check the deploy", detail: "Look at the last deploy log", agentId: PLAIN, chatId: origin.id, start: true })
  expect(started.status).toBe(201)
  const task = (await started.json()) as { id: string; chatId: string; taskChatId: string | null; byAgentId: string | null; title: string }
  expect(task).toMatchObject({ chatId: origin.id, byAgentId: null, title: "Check the deploy" })
  const said = await answered(task.taskChatId!)
  expect(said[0]).toMatchObject({ role: "user" })
  expect(said[0]!.text).toStartWith("Look at the last deploy log")
  expect(said.some((m) => m.role === "assistant")).toBe(true) // the turn was queued and ran

  // Planned: a task with no chat until it starts; starting it twice keeps the one chat. Its own private channel in a project.
  const project = await api((c) => c.projects.create({ payload: { name: "Tasks by hand", brief: "" } }))
  await crew(project.id, PLAIN)
  const planned = (await (await post("/api/tasks", { title: "Write the notes", detail: "Release notes for 1.2", agentId: PLAIN, projectId: project.id, start: false })).json()) as typeof task
  expect(planned.taskChatId).toBeNull()
  expect(planned.chatId).not.toBe(origin.id)
  const first = (await (await post(`/api/tasks/${planned.id}/start`, {})).json()) as typeof task
  expect(first.taskChatId).not.toBeNull()
  expect((await answered(first.taskChatId!))[0]!.text).toStartWith("Release notes for 1.2")
  expect(((await (await post(`/api/tasks/${planned.id}/start`, {})).json()) as typeof task).taskChatId).toBe(first.taskChatId)

  // Both or neither place: 400. A chat or project that doesn't exist, or an agent from another project: 404.
  expect((await post("/api/tasks", { title: "x", agentId: PLAIN, chatId: origin.id, projectId: project.id, start: false })).status).toBe(400)
  expect((await post("/api/tasks", { title: "x", agentId: PLAIN, start: false })).status).toBe(400)
  expect((await post("/api/tasks", { title: "", agentId: PLAIN, chatId: origin.id, start: false })).status).toBe(400)
  expect((await post("/api/tasks", { title: "x", agentId: PLAIN, chatId: crypto.randomUUID(), start: false })).status).toBe(404)
  const foreign = await agentIn(project.id, { name: "Local", instructions: "", model: "claude-cli/sonnet" })
  expect((await post("/api/tasks", { title: "x", agentId: foreign.id, chatId: origin.id, start: false })).status).toBe(404)
  expect((await post(`/api/tasks/${crypto.randomUUID()}/start`, {})).status).toBe(404)
})

test("deleting a task stops its work and closes its pending card, and keeps the conversations", async () => {
  const origin = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [PLAIN], model: "claude-cli/sonnet" } }))
  const made = await fetch(`${base}/api/tasks`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Ask me", detail: 'tool:zorel_ask_user {"question":"Which one?"}', agentId: PLAIN, chatId: origin.id, start: true }) })
  const task = (await made.json()) as { id: string; taskChatId: string }
  const cards = async () => (await rpc((c) => c.approvals())).filter((a) => a.chatId === task.taskChatId)
  for (let i = 0; i < 100 && !(await cards()).length; i++) await Bun.sleep(50)
  expect(await cards()).toHaveLength(1) // it is at work, waiting on the person

  const remove = () => fetch(`${base}/api/tasks/${task.id}`, { method: "DELETE" })
  expect((await remove()).status).toBe(204)
  expect(await Effect.runPromise(db.activeTurns(task.taskChatId))).toEqual([])
  expect(await cards()).toEqual([])
  expect((await api((c) => c.tasks.list({ query: { open: "1" } }))).some((t) => t.id === task.id)).toBe(false)
  expect((await api((c) => c.chats.list())).some((c) => c.id === task.taskChatId)).toBe(true)
  expect((await remove()).status).toBe(404)
})

// ---------- the vault (spec 048) ----------
test("vault: a login is for one exact address, https except on this computer", () => {
  expect(loginOrigin("github.com")).toBe("https://github.com")
  expect(loginOrigin(" https://GitHub.com/login?x=1 ")).toBe("https://github.com")
  expect(loginOrigin("http://localhost:3000/in")).toBe("http://localhost:3000")
  for (const bad of ["http://github.com", "ftp://github.com", "https://user:pass@github.com", "javascript:alert(1)", "file:///etc/hosts", ""]) expect(loginOrigin(bad)).toBeUndefined()
})

const SAVED = "planted-Secret & 9"
test("vault: the API never gives a password back; a new address needs it again", async () => {
  const item = await api((c) => c.vault.create({ payload: { name: "Shop", site: "shop.example/login", username: "ana", password: SAVED, agentIds: [], unattended: false } }))
  expect(item).toMatchObject({ origin: "https://shop.example", hasPassword: true })
  const update = (payload: Parameters<HttpApiClient.ForApi<typeof Api>["vault"]["update"]>[0]["payload"]) => api((c) => c.vault.update({ params: { id: item.id }, payload }))
  await expect(update({ site: "evil.example" })).rejects.toThrow()
  expect((await update({ name: "The shop" })).origin).toBe("https://shop.example")
  expect((await update({ site: "https://new.example", password: `${SAVED}2` })).origin).toBe("https://new.example")
  await expect(api((c) => c.vault.create({ payload: { name: "Bad", site: "http://shop.example", username: "", password: SAVED, agentIds: [], unattended: false } }))).rejects.toThrow()
  expect(JSON.stringify([await api((c) => c.vault.list()), await api((c) => c.settings.audit({ query: {} }))])).not.toContain("planted-Secret")
  await api((c) => c.vault.remove({ params: { id: item.id } }))
  expect(await api((c) => c.vault.list())).toEqual([])
  await expect(api((c) => c.vault.uses({ params: { id: item.id } }))).rejects.toThrow()
})

test("vault: only the agents on the list, only while they are on it; the request card answers with what was saved", async () => {
  const [yes, no] = await Promise.all(["Yes", "No"].map((name) => api((c) => c.agents.create({ payload: { name, instructions: "", model: "claude-cli/sonnet" } }))))
  const chatOf = (id: string) => api((c) => c.chats.create({ payload: { projectId: null, agentIds: [id], model: "claude-cli/sonnet" } }))
  const [a, b] = [await chatOf(yes!.id), await chatOf(no!.id)]
  const said = async (chatId: string, text: string, decide?: (a: Approval) => boolean | Promise<boolean>) => dones((await send(chatId, { text }, decide)).events)[0]!.text
  const item = await api((c) => c.vault.create({ payload: { name: "Site", site: "https://site.example", username: "ana", password: SAVED, agentIds: [yes!.id], unattended: false } }))
  expect(await said(a.id, "tool:zorel_vault_list {}")).toContain(`Site [${item.id}]: https://site.example, username ana`)
  expect(await said(b.id, "tool:zorel_vault_list {}")).toContain("No saved login for you")
  expect(await said(b.id, `tool:zorel_vault_login {"item":"${item.id}","password_ref":"e1"}`)).toContain("no login with that id")
  await api((c) => c.vault.update({ params: { id: item.id }, payload: { agentIds: [] } }))
  expect(await said(a.id, "tool:zorel_vault_list {}")).toContain("No saved login for you")

  // Approved without saving one: nothing was saved, whatever the card said.
  const ask = 'tool:zorel_vault_request {"site":"https://new.example/in","reason":"read the bill"}'
  expect(await said(a.id, ask, () => true)).toContain("didn't save a login")
  const saved = await said(a.id, ask, async (card) => {
    expect(card).toMatchObject({ tool: "zorel_vault_request", summary: "https://new.example" })
    await api((c) => c.vault.create({ payload: { name: "New", site: card.summary, username: "", password: SAVED, agentIds: [yes!.id], unattended: false } }))
    return true
  })
  expect(saved).toContain("The user saved it")
  expect(saved).not.toContain("planted-Secret")
  for (const i of await api((c) => c.vault.list())) await api((c) => c.vault.remove({ params: { id: i.id } }))
})

const chromium = existsSync("/Applications/Google Chrome.app") || !!Bun.which("google-chrome") || !!process.env.PLAYWRIGHT_BROWSERS_PATH
test.skipIf(!chromium)("vault: an agent signs in and the password is in no reply, event, step, card, history or audit entry, even when the site shows it", async () => {
  const got: string[] = []
  const shop = Bun.serve({
    port: 0, hostname: "127.0.0.1",
    fetch: (req) => {
      const p = new URL(req.url).searchParams.get("p")
      if (p) got.push(p)
      return new Response(`<title>Shop</title>${p ? `Your password is ${p}.` : `<form><label>User <input name="u"></label><label>Password <input name="p" type="password"></label><button>Enter</button></form>`}`, { headers: { "content-type": "text/html" } })
    }
  })
  try {
    const agent = await api((c) => c.agents.create({ payload: { name: "Buyer", instructions: "", model: "claude-cli/sonnet", access: "ask" } }))
    const chat = await api((c) => c.chats.create({ payload: { projectId: null, agentIds: [agent.id], model: "claude-cli/sonnet" } }))
    const item = await api((c) => c.vault.create({ payload: { name: "Shop", site: `http://127.0.0.1:${shop.port}`, username: "ana", password: SAVED, agentIds: [agent.id], unattended: false } }))
    const seen: unknown[] = []
    const say = async (text: string, decide: boolean | "always" = true) => {
      const r = await send(chat.id, { text }, (card) => (seen.push(card), decide))
      seen.push(r)
      return dones(r.events)[0]!.text
    }
    await say(`tool:browser_navigate {"url":"http://127.0.0.1:${shop.port}/"}`)
    const snap = await say("tool:browser_snapshot {}")
    const ref = (name: string) => new RegExp(`textbox "${name}"[^\\n]*\\[ref=([^\\]]+)\\]`).exec(snap)![1]!
    const signIn = `tool:zorel_vault_login {"item":"${item.id}","username_ref":"${ref("User")}","password_ref":"${ref("Password")}","submit":true}`
    expect(await say(signIn, false)).toContain("declined") // access "ask": a card first
    expect(got).toEqual([])
    const done = await say(signIn, "always")
    expect(got).toEqual([SAVED])
    expect(done).toContain("Typed and submitted")
    expect((await api((c) => c.agents.list())).find((x) => x.id === agent.id)!.permissions.always).toContain(`vault:${item.id}`)
    expect(await say("tool:browser_snapshot {}")).toContain("Your password is ***.")
    expect((await api((c) => c.vault.uses({ params: { id: item.id } }))).map((u) => [u.ok, u.agentId])).toEqual([[true, agent.id], [false, agent.id]])
    seen.push(await api((c) => c.chats.messages({ params: { id: chat.id }, query: {} } as never)), await api((c) => c.vault.list()), await api((c) => c.settings.audit({ query: {} })))
    for (const form of [SAVED, encodeURIComponent(SAVED), "planted-Secret"]) expect(JSON.stringify(seen)).not.toContain(form)
    await api((c) => c.vault.remove({ params: { id: item.id } }))
  } finally {
    shop.stop(true)
  }
}, 60_000)

test("a commit goes on when the screen that asked for it closes", async () => {
  if (!existsSync(SANDBOX_EXEC) && !bwrapPath()) return // the hook that makes it slow only runs where hooks are confined
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "zorel-left-")))
  const sh = (...args: string[]) => Bun.spawnSync(["git", "-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: dir }).stdout.toString()
  sh("init", "-q", "-b", "main")
  sh("config", "user.name", "T")
  sh("config", "user.email", "t@example.com")
  writeFileSync(join(dir, "a.txt"), "1\n")
  sh("add", "-A")
  sh("commit", "-q", "-m", "first")
  writeFileSync(join(dir, ".git", "hooks", "pre-commit"), "#!/bin/sh\ntouch .git/began\nsleep 1\n", { mode: 0o755 })
  writeFileSync(join(dir, "a.txt"), "2\n")
  const project = await api((c) => c.projects.create({ payload: { name: "Left", brief: "", path: dir } }))
  await crew(project.id, PLAIN)
  const chat = await api((c) => c.chats.create({ payload: { projectId: project.id, agentIds: [PLAIN], model: "ollama/llama3" } }))
  const gone = new AbortController()
  const asked = fetch(`${base}/api/chats/${chat.id}/git/commit`, { method: "POST", signal: gone.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "second" }) }).then((r) => r.status, () => "left")
  for (let i = 0; i < 400 && !existsSync(join(dir, ".git", "began")); i++) await Bun.sleep(25)
  gone.abort()
  expect(await asked).toBe("left")
  const log = () => sh("log", "--format=%s").trim().split("\n")
  for (let i = 0; i < 200 && log().length < 2; i++) await Bun.sleep(25)
  expect(log()).toEqual(["second", "first"])
}, 30_000)

test("removing a connector goes on when the screen that asked for it closes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-slow-end-"))
  // A local server that takes a while to end once its input closes.
  const script = join(dir, "server.js")
  writeFileSync(script, `
const { writeFileSync } = require("node:fs")
const results = { initialize: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "s", version: "1" } }, "tools/list": { tools: [] } }
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line)
  if (results[m.method]) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: m.id, result: results[m.method] }) + "\\n")
}).on("close", () => { writeFileSync(process.argv[2], ""); setTimeout(() => process.exit(0), 700) })
`)
  const ending = join(dir, "ending")
  const server = await api((c) => c.tools.create({ payload: { projectId: null, name: "slow-end", command: process.execPath, args: [script, ending], url: "", env: {}, mode: "read" } }))
  expect((await api((c) => c.tools.inspect({ params: { id: server.id } }))).error).toBeNull()
  const gone = new AbortController()
  const asked = fetch(`${base}/api/mcp/${server.id}`, { method: "DELETE", signal: gone.signal }).then((r) => r.status, () => "left")
  for (let i = 0; i < 400 && !existsSync(ending); i++) await Bun.sleep(10)
  gone.abort()
  expect(await asked).toBe("left")
  const removed = async () => (await api((c) => c.settings.audit({ query: {} }))).entries.some((e) => e.action === "mcp_server.removed" && e.target.id === server.id)
  for (let i = 0; i < 80 && !(await removed()); i++) await Bun.sleep(25)
  expect(await removed()).toBe(true) // the last step
  expect((await api((c) => c.tools.list())).some((s) => s.id === server.id)).toBe(false)
  rmSync(dir, { recursive: true, force: true })
}, 30_000)

test("a meeting being created isn't cancelled when the screen that asked for it closes", async () => {
  const heard: string[] = []
  const answer = Promise.withResolvers<void>()
  const calendar = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    async fetch(req) {
      if (req.method !== "POST") return new Response(null, { status: 405 })
      const m = (await req.json()) as { id?: number; method: string; params?: { name?: string } }
      heard.push(m.params?.name ?? m.method)
      if (m.id === undefined) return new Response(null, { status: 202 })
      const tool = (name: string) => ({ name, inputSchema: { type: "object" } })
      if (m.params?.name === "create_event") await answer.promise
      const results: Record<string, unknown> = {
        initialize: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "s", version: "1" } },
        "tools/list": { tools: [tool("list_events"), tool("create_event")] },
        "tools/call": { content: [{ type: "text", text: m.params?.name === "list_events" ? "[]" : "{}" }] }
      }
      return Response.json({ jsonrpc: "2.0", id: m.id, result: results[m.method] })
    }
  })
  const server = await api((c) => c.tools.create({ payload: { projectId: null, name: "cal", command: "", args: [], url: calendar.url.href, env: {}, mode: "approve", auth: "oauth" } }))
  await Effect.runPromise(vault.set(oauthKey(server.id, "local"), JSON.stringify({ tokens: { access_token: "t", token_type: "bearer" } })))
  const times = (name: string) => heard.filter((x) => x === name).length
  const week = () => fetch(`${base}/api/agenda?from=0&to=86400000`).then((r) => r.status)
  expect(await week()).toBe(200)
  const gone = new AbortController()
  const start = Date.now() + 3_600_000
  const asked = fetch(`${base}/api/agenda/meetings`, { method: "POST", signal: gone.signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Sync", start, end: start + 1_800_000 }) }).then((r) => r.status, () => "left")
  for (let i = 0; i < 400 && !times("create_event"); i++) await Bun.sleep(10)
  gone.abort()
  expect(await asked).toBe("left")
  await Bun.sleep(200) // the server hears that the screen left
  expect(times("notifications/cancelled")).toBe(0)
  answer.resolve()
  for (let i = 0; i < 100 && times("list_events") < 2; i++) await week().then(() => Bun.sleep(20))
  expect(times("list_events")).toBe(2) // and the week was read again: the remembered one didn't have the meeting
  await api((c) => c.tools.remove({ params: { id: server.id } }))
  void calendar.stop(true)
}, 30_000)

test("a project from a repository given up while it clones leaves no folder and no project", async () => {
  const reached = Promise.withResolvers<void>()
  const silent = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: { open: () => reached.resolve(), data: () => undefined } }) // a host that never answers
  const path = join(realpathSync(mkdtempSync(join(tmpdir(), "zorel-cloning-"))), "app")
  const gone = new AbortController()
  const body = JSON.stringify({ name: "Cloning", brief: "", path, repository: `https://127.0.0.1:${silent.port}/me/app.git` })
  const asked = fetch(`${base}/api/projects`, { method: "POST", signal: gone.signal, headers: { "content-type": "application/json" }, body }).then((r) => r.status, () => "left")
  await reached.promise
  expect(existsSync(path)).toBe(true)
  gone.abort()
  expect(await asked).toBe("left")
  for (let i = 0; i < 400 && existsSync(path); i++) await Bun.sleep(25)
  expect(existsSync(path)).toBe(false)
  expect((await api((c) => c.projects.list())).some((p) => p.name === "Cloning")).toBe(false)
  silent.stop(true)
}, 30_000)

test("meetings: only a Meet link starts a call, its link never comes back, and it ends `unavailable` when the bot is disabled", async () => {
  const post = (url: string) => fetch(`${base}/api/meetings`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url }) })
  expect((await post("https://zoom.us/j/123")).status).toBe(400)
  expect((await post("not a link")).status).toBe(400)
  const link = "https://meet.google.com/abc-defg-hij?authuser=1"
  // Nobody signed Zorel Notes in: no bot goes out.
  const refused = await post(link)
  expect([refused.status, await refused.json()]).toMatchObject([409, { reason: "signin_required" }])
  await Effect.runPromise(vault.set(MEETING_ACCOUNT_KEY, JSON.stringify([{ name: "__Secure-1PSID", value: "test-session", domain: ".google.com", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" }])))
  const started = await post(link)
  expect(started.status).toBe(200)
  const meeting = (await started.json()) as { id: string; state: string }
  expect(JSON.stringify(meeting)).not.toContain("abc-defg-hij") // the link never comes back
  let detail = await api((c) => c.meetings.get({ params: { id: meeting.id }, query: {} }))
  for (let i = 0; i < 100 && detail.meeting.state !== "failed"; i++) {
    await Bun.sleep(20)
    detail = await api((c) => c.meetings.get({ params: { id: meeting.id }, query: {} }))
  }
  expect([detail.meeting.state, detail.meeting.failure]).toEqual(["failed", "unavailable"])
  expect(detail.segments).toEqual([])
  expect((await api((c) => c.meetings.list())).map((m) => m.id)).toContain(meeting.id)
  expect((await fetch(`${base}/api/meetings/nobody`)).status).toBe(404)
  await api((c) => c.meetings.leave({ params: { id: meeting.id } })) // a call already over: nothing to leave, no error
  const retry = await api((c) => c.meetings.retry({ params: { id: meeting.id } }))
  expect(retry.id).not.toBe(meeting.id)
  expect(JSON.stringify(retry)).not.toContain("abc-defg-hij")
  expect((await api((c) => c.meetings.get({ params: { id: meeting.id }, query: {} }))).meeting.failure).toBe("unavailable")
  expect((await fetch(`${base}/api/meetings/nobody/retry`, { method: "POST" })).status).toBe(404)
  await Effect.runPromise(vault.set(MEETING_ACCOUNT_KEY, ""))
})

test("a meeting is dated on its person's day, not the UTC one", async () => {
  const meeting = await Effect.runPromise(db.addMeeting({ personId: "local", title: "Late call", urlSealed: "x", keyHash: "pk-day" }))
  await Effect.runPromise(db.setMeetingState(meeting.id, "ended", { startedAt: Date.parse("2026-03-01T01:00:00Z") })) // 22:00 on 28/02 in São Paulo
  await Effect.runPromise(db.setMeetingItems(meeting.id, [{ kind: "action", text: "Send the budget", owner: null, due: null, segments: [] }]))
  const zone = await Effect.runPromise(db.preference("timeZone"))
  await Effect.runPromise(db.setPreference("timeZone", "America/Sao_Paulo"))
  try {
    const ids = (await Effect.runPromise(db.meetingItemsOf(meeting.id))).map((i) => i.id)
    const accepted = await api((c) => c.meetings.acceptItems({ params: { id: meeting.id }, payload: { ids } }))
    expect((await Effect.runPromise(db.suggestionsOf("local"))).find((s) => s.id === accepted.suggestionId)?.detail).toContain("2026-02-28")
  } finally {
    await Effect.runPromise(db.setPreference("timeZone", zone ?? ""))
  }
})

test("meeting points: accept offers one suggestion, dismiss and restore move the count in Notifications, and only an ended meeting of yours is deleted", async () => {
  const add = (personId: string, state: "ended" | "in_call", key: string) => Effect.runPromise(db.addMeeting({ personId, title: "Planning", urlSealed: "x", keyHash: key }).pipe(Effect.tap((m) => db.setMeetingState(m.id, state, {}))))
  const mine = await add("local", "ended", "pk1")
  const others = await add("someone-else", "ended", "pk2")
  const live = await add("local", "in_call", "pk3")
  await Effect.runPromise(db.setMeetingItems(mine.id, [
    { kind: "action", text: "Send the budget", owner: null, due: null, segments: [] },
    { kind: "question", text: "Who owns the launch?", owner: null, due: null, segments: [] }
  ]))
  await Effect.runPromise(db.setMeetingItems(others.id, [{ kind: "action", text: "Not yours", owner: null, due: null, segments: [] }]))
  const ids = (await Effect.runPromise(db.meetingItemsOf(mine.id))).map((i) => i.id)
  const open = async () => (await api((c) => c.meetings.pendingItems())).find((m) => m.meetingId === mine.id)?.open
  expect(await open()).toBe(2)
  expect((await api((c) => c.meetings.pendingItems())).some((m) => m.meetingId === others.id)).toBe(false)

  // Renamed by its person only, and never to nothing.
  const rename = (id: string, title: string) => fetch(`${base}/api/meetings/${id}/title`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ title }) })
  expect((await api((c) => c.meetings.rename({ params: { id: mine.id }, payload: { title: "  Launch planning " } }))).title).toBe("Launch planning")
  expect((await Effect.runPromise(db.meeting(mine.id)))?.title).toBe("Launch planning")
  expect((await rename(mine.id, "   ")).status).toBe(400)
  expect((await rename(others.id, "Mine now")).status).toBe(404)

  const accepted = await api((c) => c.meetings.acceptItems({ params: { id: mine.id }, payload: { ids: [ids[0]!] } }))
  expect((await Effect.runPromise(db.suggestionsOf("local"))).some((s) => s.id === accepted.suggestionId)).toBe(true)
  expect(await open()).toBe(1)
  // Started from the picked agent, the points go to Zorel's own hidden specialist, which lends no more than the model.
  const todo = await Effect.runPromise(db.createMcpServer({ ownerId: "local", projectId: null, name: "Todoist", url: "http://127.0.0.1:9/mcp", command: "", args: [], envKeys: [], auth: "none", mode: "approve" }))
  const started = await api((c) => c.suggestions.start({ params: { id: accepted.suggestionId }, payload: { agentId: PLAIN } }))
  const specialist = (await Effect.runPromise(db.agents())).find((a) => a.builtin === "meetings")
  expect(specialist?.name).toBe("Zorel")
  expect(specialist?.permissions?.grants[todo.id]).toBe("write")
  await Effect.runPromise(db.removeMcpServer(todo.id))
  expect((await Effect.runPromise(db.task(started.taskId)))?.agentId).toBe(specialist!.id)
  expect((await fetch(`${base}/api/meetings/${mine.id}/items/accept`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids: ["nothing-here"] }) })).status).toBe(400)
  expect((await fetch(`${base}/api/meetings/${others.id}/items/accept`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }) })).status).toBe(404)

  await api((c) => c.meetings.setItemsStatus({ params: { id: mine.id }, payload: { ids: [ids[1]!], status: "dismissed" } }))
  expect(await open()).toBeUndefined()
  await api((c) => c.meetings.setItemsStatus({ params: { id: mine.id }, payload: { ids: [ids[1]!], status: "open" } }))
  expect(await open()).toBe(1)

  expect((await fetch(`${base}/api/meetings/${live.id}/record`, { method: "DELETE" })).status).toBe(409) // a call still going is left first
  expect((await fetch(`${base}/api/meetings/${others.id}/record`, { method: "DELETE" })).status).toBe(404)
  expect((await fetch(`${base}/api/meetings/${mine.id}/record`, { method: "DELETE" })).status).toBe(204)
  expect((await fetch(`${base}/api/meetings/${mine.id}`)).status).toBe(404)
})

test("meeting bot settings persist without environment variables", async () => {
  const url = `${base}/api/settings/meetings`
  const read = async () => (await fetch(url)).json()
  const save = async (enabled: boolean) => {
    const response = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ enabled, canEdit: true, accountConfigured: false })
  }
  expect(await read()).toMatchObject({ enabled: false, canEdit: true, accountConfigured: false })
  try {
    await save(true)
    expect(await read()).toMatchObject({ enabled: true, canEdit: true, accountConfigured: false })
    await Effect.runPromise(vault.set(MEETING_ACCOUNT_KEY, MEETING_ACCOUNT_NEEDS_SIGN_IN))
    expect(await read()).toMatchObject({ enabled: true, canEdit: true, accountConfigured: false, accountNeedsSignIn: true })
    const start = await fetch(`${base}/api/meetings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://meet.google.com/xyz-abcd-efg" })
    })
    expect(start.status).toBe(409)
    expect(await start.json()).toMatchObject({ _tag: "MeetingStartConflict", reason: "signin_required" })
  } finally {
    await Effect.runPromise(vault.set(MEETING_ACCOUNT_KEY, ""))
    await save(false)
  }
  expect(await read()).toMatchObject({ enabled: false, canEdit: true, accountConfigured: false })
})

test("meeting speech and summary models are chosen and deleted in settings", async () => {
  const url = `${base}/api/settings/meetings`
  const put = (body: object) => fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const first = await (await fetch(url)).json()
  expect(first.speechModel).toBe("parakeet-v3")
  expect(first.speechModels.map((m: { id: string }) => m.id)).toEqual(["parakeet-v3", "whisper-turbo", "whisper-small", "whisper-base", "openrouter"])
  expect(first.summaryModel).toBeNull()
  try {
    expect(await (await put({ speechModel: "whisper-base", summaryModel: "openai/gpt-x" })).json()).toMatchObject({ speechModel: "whisper-base", summaryModel: "openai/gpt-x" })
    expect((await fetch(`${url}/models/whisper-base`, { method: "DELETE" })).status).toBe(204)
    expect((await fetch(`${url}/models/parakeet-v3`, { method: "DELETE" })).status).toBe(204)
    expect((await put({ speechModel: "nope" })).status).toBe(400)
  } finally {
    await put({ speechModel: "parakeet-v3", summaryModel: null })
  }
})

test("dictation without a speech model says so and offers the ones that run here", async () => {
  const state = await (await fetch(`${base}/api/dictation`)).json()
  expect(state).toMatchObject({ ready: false, canDownload: true })
  expect(state.models.map((m: { id: string }) => m.id)).not.toContain("openrouter")
  const say = (audio: string) => fetch(`${base}/api/dictation`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ audio }) })
  expect((await say("AAAA")).status).toBe(409)
  expect((await say("")).status).toBe(400)
})
