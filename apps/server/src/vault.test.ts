// Who may use a person's saved logins (spec 048), checked on the store: what the API tests can't set up with one person.
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { profileOf } from "./browser.ts"
import { Store } from "./db.ts"
import { usableItems, vaultClosed, type VaultAsk } from "./vault.ts"

const inStore = <A>(body: Effect.Effect<A, never, Store>) => Effect.runPromise(body.pipe(Effect.provide(Store.layer(":memory:"))))
const setUp = Effect.gen(function* () {
  const store = yield* Store
  const agent = yield* store.createAgent({ name: "Ana's", instructions: "", model: "claude-cli/sonnet" } as never)
  const make = (over: object = {}) => store.createChat({ projectId: null, agentIds: [agent.id], model: agent.model, ownerId: "ana", ...over })
  const add = (id: string, ownerId: string, unattended = false) => store.addVaultItem({ id, ownerId, name: id, origin: "https://a.example", username: "", agentIds: [agent.id], unattended })
  const say = (chatId: string, authorPersonId: string | null) =>
    store.addMessage({ chatId, role: "user", agentId: null, text: "x", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0, authorPersonId })
  const ask = (chatId: string, over: Partial<VaultAsk> = {}): VaultAsk => ({ agentId: agent.id, person: "ana", chatId, turn: { automatic: false, outside: false, createdAt: Date.now() + 10_000 }, profile: profileOf(agent.id, "ana"), ...over })
  const names = (a: VaultAsk) => Effect.map(usableItems(store, a), (items) => items.map((i) => i.id))
  yield* add("mine", "ana")
  yield* add("mine-always", "ana", true)
  yield* add("bia's", "bia", true)
  return { store, make, say, ask, names }
})

test("only the person's own items, in a chat nobody else sees, in a browser of their own", () =>
  inStore(
    Effect.gen(function* () {
      const { store, make, say, ask, names } = yield* setUp
      const chat = yield* make()
      yield* say(chat.id, "ana")
      expect(yield* names(ask(chat.id))).toEqual(["mine", "mine-always"])
      expect(yield* vaultClosed(store, ask(chat.id, { person: "bia" }))).toContain("nobody but their owner") // someone else's turn in Ana's chat
      expect(yield* names(ask(chat.id, { profile: profileOf("x", "p-project") }))).toEqual([])
      expect(yield* names(ask(chat.id, { agentId: undefined }))).toEqual([])
      const shared = yield* make({ people: [{ personId: "ana", role: "owner" }, { personId: "bia", role: "member" }] })
      yield* say(shared.id, "ana")
      expect(yield* names(ask(shared.id))).toEqual([])
    })
  ))

test("with nobody there (a routine, text from outside), only the items the person allowed for that", () =>
  inStore(
    Effect.gen(function* () {
      const { make, say, ask, names } = yield* setUp
      const now = { automatic: false, outside: false, createdAt: Date.now() + 10_000 }
      const chat = yield* make()
      yield* say(chat.id, "ana")
      for (const turn of [{ ...now, automatic: true }, { ...now, outside: true }]) expect(yield* names(ask(chat.id, { turn }))).toEqual(["mine-always"])
      // A task handed over in that chat is the person's too.
      const task = yield* make({ parentId: chat.id })
      yield* say(task.id, null)
      expect(yield* names(ask(task.id, { turn: now }))).toEqual(["mine", "mine-always"])
      // A routine's prompt is nobody's, nor is a task its turn hands over, even without the turn's own mark.
      const routine = yield* make()
      yield* say(routine.id, null)
      expect(yield* names(ask(routine.id, { turn: now }))).toEqual(["mine-always"])
      const handed = yield* make({ parentId: routine.id })
      yield* say(handed.id, null)
      expect(yield* names(ask(handed.id, { turn: now }))).toEqual(["mine-always"])
    })
  ))
