// A turn that goes on in another one (Retry, an approved access request, a service just connected) keeps the level and the person it had.
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Repository, Store } from "#server/db"
import { runWith, scripted, until } from "#server/fixtures/scripted-team"
import { Runtime } from "#server/runtime"

const world = Effect.gen(function* () {
  const [store, runtime] = [yield* Store, yield* Runtime]
  const agent = yield* store.createAgent({ name: "Ana", instructions: "", model: "x/y", access: "full" })
  const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
  const webhook = (text: string) => runtime.send({ chatId: chat.id, clientId: crypto.randomUUID(), text }, { outside: true, personId: "bia" })
  return { store, runtime, agent, chat, webhook }
})
const ended = (store: Repository) => Effect.all([store.turnsIn("completed"), store.turnsIn("failed")]).pipe(Effect.map((t) => t.flat()))
const kept = (t: { outside: boolean; personId: string | null }) => [t.outside, t.personId]

test("text from outside: Retry, an approved access request and a service just connected all go on at that level, for that person", () => {
  let tries = 0
  const engine = scripted(async (t) => {
    if (t.last === "fail" && ++tries === 1) return "FAIL"
    if (t.last === "web") return t.call("zorel_request_access", { what: "web", reason: "look it up" })
    if (t.last === "notion") return t.call("zorel_request_access", { what: "Notion", level: "read", reason: "read the page" })
    return "ok"
  })
  return runWith(engine, Effect.gen(function* () {
    const { store, runtime, agent, chat, webhook } = yield* world
    yield* store.updateAgent(agent.id, { permissions: { ...agent.permissions!, web: false } })
    const yes = Effect.gen(function* () {
      yield* until(() => Effect.map(store.openApprovals(), (a) => a.length > 0))
      yield* runtime.decide((yield* store.openApprovals())[0]!.id, "approved")
    })
    yield* webhook("fail")
    yield* until(() => Effect.map(store.turnsIn("failed"), (t) => t.length === 1))
    yield* runtime.retry(chat.id, (yield* store.messages(chat.id)).at(-1)!.id)
    yield* until(() => Effect.map(ended(store), (t) => t.length === 2))
    yield* webhook("web")
    yield* yes
    yield* until(() => Effect.map(ended(store), (t) => t.length === 4))
    yield* webhook("notion")
    yield* yes
    yield* until(() => Effect.map(ended(store), (t) => t.length === 5))
    yield* store.createMcpServer({ name: "Notion", command: "", args: [], url: "http://127.0.0.1:9", envKeys: [], auth: "none", mode: "read", projectId: null, ownerId: null })
    yield* until(() => Effect.map(ended(store), (t) => t.length === 6), 600) // the watch looks every 3 seconds
    expect((yield* ended(store)).map(kept)).toEqual(Array.from({ length: 6 }, () => [true, "bia"]))
  }))
}, 15_000)

test("a webhook's reply cut by a restart is retried at the level it had; one kept without its turn narrows when the chat holds outside text", async () => {
  const db = join(mkdtempSync(join(tmpdir(), "zorel-retry-")), "zorel.db")
  const chatId = await runWith(scripted(() => "ok"), Effect.gen(function* () {
    const { store, chat, webhook } = yield* world
    yield* webhook("hi")
    yield* until(() => Effect.map(store.turnsIn("completed"), (t) => t.length === 1))
    const t = yield* store.enqueueTurn({ chatId: chat.id, agentId: chat.agentIds[0]!, model: "x/y", clientId: null, depth: 0, outside: true, personId: "bia" })
    yield* store.startTurn(t.id)
    yield* store.addStep({ turnId: t.id, kind: "run", title: "deploy", tool: "run", args: "deploy", files: [], status: "running" }) // uncertain: not resumed
    return chat.id
  }), db)
  await runWith(scripted(() => "ok"), Effect.gen(function* () {
    const [store, runtime] = [yield* Store, yield* Runtime]
    const cut = (yield* store.messages(chatId)).at(-1)!
    expect(cut.error).toBe("server_restarted")
    yield* runtime.retry(chatId, cut.id)
    yield* until(() => Effect.map(store.turnsIn("completed"), (t) => t.length === 2))
    const old = yield* store.addMessage({ chatId, role: "assistant", agentId: cut.agentId, text: "", model: "x/y", error: "server_restarted", steps: [], inputTokens: 0, outputTokens: 0 })
    yield* runtime.retry(chatId, old.id)
    yield* until(() => Effect.map(store.turnsIn("completed"), (t) => t.length === 3))
    expect((yield* store.turnsIn("completed")).slice(1).map((t) => t.outside)).toEqual([true, true])
    expect((yield* store.turnsIn("completed"))[1]!.personId).toBe("bia")
  }), db)
})

test("Send now, and a no with words, speak for whoever wrote them, not for the last person who did", () =>
  runWith(scripted((t) => (t.last === "web" ? t.call("zorel_request_access", { what: "web", reason: "look it up" }) : "ok")), Effect.gen(function* () {
    const { store, runtime, agent, chat } = yield* world
    yield* store.updateAgent(agent.id, { permissions: { ...agent.permissions!, web: false } })
    const done = (n: number) => until(() => Effect.map(ended(store), (t) => t.length === n))
    yield* runtime.send({ chatId: chat.id, clientId: "1", text: "hi" }, { personId: "ana" })
    yield* done(1)
    yield* runtime.steer(chat.id, "web", undefined, "bia")
    yield* until(() => Effect.map(store.openApprovals(), (a) => a.length > 0))
    yield* runtime.decide((yield* store.openApprovals())[0]!.id, "denied", "use the files", undefined, undefined, "rui")
    yield* done(3)
    expect((yield* ended(store)).map((t) => t.personId).sort()).toEqual(["ana", "bia", "rui"])
  })))
