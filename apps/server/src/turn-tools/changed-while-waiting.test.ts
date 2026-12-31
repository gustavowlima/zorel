// A card may wait for minutes: what the person changed meanwhile stays, and the agent hears it instead of overwriting it.
import { expect, test } from "bun:test"
import type { Agent, Chat } from "@zorel/contracts"
import { Effect } from "effect"
import { type Repository, Store } from "#server/db"
import { runWith, scripted, until } from "#server/fixtures/scripted-team"
import { Runtime } from "#server/runtime"
import { Secrets, vaultKey } from "#server/secrets"

type World = { readonly store: Repository; readonly agent: Agent; readonly chat: Chat }
// The agent calls `name`; `meanwhile` happens while its card waits; the person says yes. Answers what the agent heard.
const approvedAfter = (w: World, said: string[], meanwhile: Effect.Effect<unknown>, outside = false) =>
  Effect.gen(function* () {
    const runtime = yield* Runtime
    yield* runtime.send({ chatId: w.chat.id, clientId: crypto.randomUUID(), text: "go" }, { outside, personId: "local" })
    yield* until(() => Effect.map(w.store.openApprovals(), (a) => a.length > 0))
    yield* meanwhile
    yield* runtime.decide((yield* w.store.openApprovals())[0]!.id, "approved")
    yield* until(() => Effect.sync(() => said.length > 0))
    return said[0]!
  })
const world = (over: Partial<Agent> = {}) =>
  Effect.gen(function* () {
    const store = yield* Store
    const agent = yield* store.createAgent({ name: "Ana", instructions: "", model: "x/y", ...over } as Parameters<Repository["createAgent"]>[0])
    const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y", ownerId: "local" })
    return { store, agent, chat }
  })
const calling = (said: string[], calls: () => ReadonlyArray<readonly [string, Record<string, unknown>]>) =>
  scripted(async (t) => {
    if (t.last !== "go") return "ok"
    let last = ""
    for (const [name, args] of calls()) last = await t.call(name, args)
    said.push(last)
    return "ok"
  })

test("a new agent joins the chat as it is now: who the person added while the card waited stays", () => {
  const said: string[] = []
  return runWith(calling(said, () => [["zorel_create_agent", { name: "Nia", instructions: "Help" }]]), Effect.gen(function* () {
    const w = yield* world()
    const bob = yield* w.store.createAgent({ name: "Bob", instructions: "", model: "x/y" })
    yield* approvedAfter(w, said, w.store.updateChat(w.chat.id, { agentIds: [w.agent.id, bob.id] }))
    const nia = (yield* w.store.agents()).find((a) => a.name === "Nia")!
    expect((yield* w.store.chat(w.chat.id))!.agentIds).toEqual([w.agent.id, bob.id, nia.id])
  }))
})

test("an agent's profile the person edited while the card waited isn't written over; another field of it may change", async () => {
  for (const [edit, want] of [[{ instructions: "Mine" }, "Mine"], [{ title: "Boss" }, "Theirs"]] as const) {
    const said: string[] = []
    await runWith(calling(said, () => [["zorel_update_agent", { agent: "@bob", instructions: "Theirs" }]]), Effect.gen(function* () {
      const w = yield* world()
      const bob = yield* w.store.createAgent({ name: "Bob", instructions: "Old", model: "x/y" })
      const heard = yield* approvedAfter(w, said, w.store.updateAgent(bob.id, edit))
      expect((yield* w.store.agent(bob.id))!.instructions).toBe(want)
      expect(heard).toContain(want === "Mine" ? "refused: Not changed: Bob changed" : "Updated Bob")
    }))
  }
})

test("a page the person edited or removed while the card waited isn't written over", async () => {
  for (const removed of [false, true]) {
    const said: string[] = []
    let id = ""
    await runWith(calling(said, () => [["zorel_knowledge_read", { page: id }], ["zorel_knowledge_write", { page: id, title: "Deploy", body: "Agent's" }]]), Effect.gen(function* () {
      const w = yield* world()
      id = (yield* w.store.savePage({ scope: "user", title: "Deploy", body: "Old" })).id
      yield* Effect.sleep("5 millis") // a later moment than the first save
      const heard = yield* approvedAfter(w, said, removed ? w.store.removePage(id) : w.store.savePage({ id, scope: "user", title: "Deploy", body: "Mine" }))
      expect(heard).toContain(removed ? "refused: The page was removed" : "refused: The page changed since you read it")
      expect((yield* w.store.pageIn(["user"], "Deploy"))?.body).toBe(removed ? undefined : "Mine")
    }))
  }
})

test("a connector removed while the card waited is not granted", () => {
  const said: string[] = []
  return runWith(calling(said, () => [["zorel_request_access", { what: "Notion", level: "write", reason: "edit" }]]), Effect.gen(function* () {
    const w = yield* world()
    const notion = yield* w.store.createMcpServer({ name: "Notion", command: "", args: [], url: "http://127.0.0.1:9", envKeys: [], auth: "none", mode: "read", projectId: null, ownerId: null })
    expect(yield* approvedAfter(w, said, w.store.removeMcpServer(notion.id))).toBe("refused: Not changed: Notion was removed.")
  }))
})

test("a login moved to another site while the card waited: its new password isn't typed on the old one", () => {
  const said: string[] = []
  return runWith(calling(said, () => [["zorel_vault_login", { item: "shop", password_ref: "e1" }]]), Effect.gen(function* () {
    const w = yield* world()
    yield* (yield* Secrets).set(vaultKey("shop"), "old password")
    yield* w.store.addVaultItem({ id: "shop", ownerId: "local", name: "Shop", origin: "https://old.example", username: "ana", agentIds: [w.agent.id], unattended: true })
    expect(yield* approvedAfter(w, said, w.store.updateVaultItem("shop", { origin: "https://new.example" }), true)).toContain("refused: The user changed this login")
  }))
})
