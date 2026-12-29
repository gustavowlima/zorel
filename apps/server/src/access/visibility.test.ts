import { expect, test } from "bun:test"
import { Effect } from "effect"
import { LOCAL_ACTOR } from "./access"
import { recall } from "#server/memory/chat"
import { Store } from "#server/db"
import { channelPolicy, decidable, ownedStore } from "./visibility"

// Spec 030: what one person may do in a channel.
const ana = { personId: "ana", role: "owner" as const }
const rui = { personId: "rui", role: "member" as const }
const bia = { personId: "bia", role: "owner" as const }
const priv = { projectId: null, ownerId: "ana", visibility: "private" as const, people: [] }
const shared = { projectId: null, ownerId: "ana", visibility: "shared" as const, people: [ana, rui, bia] }

test("D5: only the requester decides in a shared channel; a routine's goes to its owners", () => {
  expect(channelPolicy(priv, "rui").mayDecide("ana")).toBe(true) // private: as before, whoever reaches it
  expect(channelPolicy(shared, "rui").mayDecide("rui")).toBe(true)
  expect(channelPolicy(shared, "ana").mayDecide("rui")).toBe(false) // even an owner doesn't answer for Rui
  expect(channelPolicy(shared, "bia").mayDecide(null)).toBe(true) // a routine: any owner of the channel
  expect(channelPolicy(shared, "rui").mayDecide(null)).toBe(false)
})

test("sees: a shared channel its people, a private one its creator", () => {
  expect(channelPolicy(shared, "rui").sees).toBe(true)
  expect(channelPolicy(shared, "eva").sees).toBe(false)
  expect(channelPolicy(priv, "ana").sees).toBe(true)
  expect(channelPolicy(priv, "rui").sees).toBe(false)
})

test("D7: owners manage a shared channel's worktrees; anyone in a private one", () => {
  expect(channelPolicy(shared, "bia").mayManageWorktrees).toBe(true)
  expect(channelPolicy(shared, "rui").mayManageWorktrees).toBe(false)
  expect(channelPolicy(priv, "ana").mayManageWorktrees).toBe(true)
  expect(channelPolicy(shared, "bia").isOwner).toBe(true)
})

test("people: an owner sets the list; a member may only leave", () => {
  expect(channelPolicy(shared, "ana").mayEditPeople([ana])).toBe(true)
  expect(channelPolicy(shared, "rui").mayEditPeople([ana, bia])).toBe(true) // leaves
  expect(channelPolicy(shared, "rui").mayEditPeople([ana])).toBe(false) // also drops Bia
  expect(channelPolicy(shared, "rui").mayEditPeople([ana, { ...bia, role: "member" }])).toBe(false) // changes a role
  expect(channelPolicy(shared, "rui").mayEditPeople([ana, rui, bia, { personId: "eva", role: "member" }])).toBe(false) // adds someone
  expect(channelPolicy(shared, "eva").mayEditPeople([ana, rui, bia])).toBe(false) // not in it
})

const withStore = <A>(f: (r: typeof Store.Service) => Effect.Effect<A, never, Store>) => Effect.runPromise(Effect.scoped(Effect.gen(function* () { return yield* f(yield* Store) }).pipe(Effect.provide(Store.layer(":memory:")))))
const member = (id: string) => ({ id, role: "member" as const })
const inChannel = (...ids: string[]) => ids.map((personId) => ({ personId, role: "member" as const }))

test("recall brings words only from chats that every reader of this one may read", () =>
  withStore((r) =>
    Effect.gen(function* () {
      const project = yield* r.createProject({ name: "Site", brief: "" })
      for (const projectId of [null, project.id]) {
        const chat = (ownerId: string, people: string[] = []) => r.createChat({ projectId, agentIds: [], model: "x/y", ownerId, people: inChannel(...people) })
        const say = (chatId: string, text: string) => r.addMessage({ chatId, role: "user", agentId: null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 })
        const anas = yield* chat("ana")
        const both = yield* chat("ana", ["rui"])
        const ruis = yield* chat("rui")
        const here = yield* chat("rui")
        yield* say(anas.id, "the salary budget of Ana alone")
        yield* say(both.id, "the salary budget both discussed")
        yield* say(ruis.id, "the salary budget of Rui alone")
        const heard = (who: string, chatId: string) =>
          Effect.map(recall(ownedStore(r, who), ["user"], "salary budget", [], { projectId, chatId, after: 0 }), (x) => x.excerpts.map((e) => e.chatId).sort())
        expect(yield* heard("rui", here.id)).toEqual([both.id, ruis.id].sort())
        // In a channel the answer is read by everyone in it: the asker's own private chats stay out too.
        const channel = yield* chat("rui", ["ana"])
        expect(yield* heard("rui", channel.id)).toEqual([both.id])
        const wider = yield* chat("rui", ["ana", "eva"])
        expect(yield* heard("rui", wider.id)).toEqual([])
        expect(yield* heard(LOCAL_ACTOR.id, here.id)).toHaveLength(3) // one person's computer: everything is theirs
      }
    })
  ))

test("one rule for every way to decide: the chat must be seen, and in a channel the card is for whoever asked", () =>
  withStore((r) =>
    Effect.gen(function* () {
      const chat = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y", ownerId: "ana", people: inChannel("rui") })
      const turn = yield* r.enqueueTurn({ chatId: chat.id, agentId: null, model: "x/y", clientId: null, depth: 0, personId: "ana" })
      const card = yield* r.addApproval({ chatId: chat.id, turnId: turn.id, stepId: null, agentId: null, kind: "tool", tool: "t", summary: "s", args: "", cwd: null, alwaysKey: null, expiresAt: Date.now() + 60_000 })
      expect((yield* decidable(member("ana"), card.id))?.id).toBe(card.id)
      expect(yield* decidable(member("rui"), card.id)).toBeUndefined() // sees it, and it isn't theirs
      expect(yield* decidable({ id: "eva", role: "admin" }, card.id)).toBeUndefined()
      expect(yield* decidable(member("ana"), "nope")).toBeUndefined()
    })
  ))
