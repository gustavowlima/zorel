// Spec 015: the person's last agent can't go, and channels answer as an agent (chosen, else the one used last).
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { Store } from "#server/db"
import { keepsAnAgent } from "#server/main"
import { dropZorel } from "#server/http/agents"
import { channelAgent } from "#server/telegram/telegram"

const run = <A, E>(e: Effect.Effect<A, E, Store>) => Effect.runPromise(e.pipe(Effect.provide(Store.layer(":memory:"))))

test("the last teammate can't be archived or deleted; the Installer and archived agents don't count", () =>
  run(
    Effect.gen(function* () {
      const store = yield* Store
      const a = yield* store.createAgent({ name: "Ana", instructions: "", model: "x/y" })
      yield* store.createAgent({ name: "Installer", instructions: "", model: "x/y", builtin: "installer" })
      const old = yield* store.createAgent({ name: "Old", instructions: "", model: "x/y" })
      yield* store.updateAgent(old.id, { archivedAt: Date.now() })
      expect((yield* keepsAnAgent(store, a.id).pipe(Effect.flip))._tag).toBe("LastAgent")
      const b = yield* store.createAgent({ name: "Bia", instructions: "", model: "x/y" })
      yield* keepsAnAgent(store, a.id) // another teammate exists: fine
      expect(b.id).toBeTruthy()
    })
  ))

test("a channel answers as the chosen agent, else the one used last, else the first", () =>
  run(
    Effect.gen(function* () {
      const store = yield* Store
      expect(yield* channelAgent(store, null)).toBeUndefined() // no agents: nobody
      const a = yield* store.createAgent({ name: "Ana", instructions: "", model: "x/y" })
      const b = yield* store.createAgent({ name: "Bia", instructions: "", model: "x/y" })
      expect((yield* channelAgent(store, null))?.id).toBe(a.id) // no chats yet: the first
      yield* store.createChat({ projectId: null, agentIds: [b.id], model: "x/y" })
      expect((yield* channelAgent(store, null))?.id).toBe(b.id) // the one used last
      expect((yield* channelAgent(store, a.id))?.id).toBe(a.id) // the chosen one wins
      yield* store.updateAgent(a.id, { archivedAt: Date.now() })
      expect((yield* channelAgent(store, a.id))?.id).toBe(b.id) // chosen but archived: the one used last
    })
  ))

test("spec 042: startup drops an old built-in Zorel agent and its direct chats; others keep their chats, the Installer stays", () =>
  run(
    Effect.gen(function* () {
      const store = yield* Store
      const ana = yield* store.createAgent({ name: "Ana", instructions: "", model: "x/y" })
      const installer = yield* store.createAgent({ name: "Installer", instructions: "", model: "x/y", builtin: "installer" })
      const zorel = yield* store.createAgent({ name: "Zorel", instructions: "", model: "x/y", builtin: "zorel" as "installer" }) // a row from before spec 042
      const direct = yield* store.createChat({ projectId: null, agentIds: [zorel.id], model: "x/y" })
      const mixed = yield* store.createChat({ projectId: null, agentIds: [ana.id, zorel.id], model: "x/y" })
      const released: string[] = []
      yield* dropZorel(store, { release: (id) => Effect.sync(() => void released.push(id)) })
      expect((yield* store.agents()).map((a) => a.id).sort()).toEqual([ana.id, installer.id].sort())
      expect(yield* store.chat(direct.id)).toBeUndefined()
      expect(released).toEqual([direct.id])
      expect((yield* store.chat(mixed.id))?.agentIds).toEqual([ana.id])
      yield* dropZorel(store, { release: () => Effect.die("nothing left to drop") }) // a second boot does nothing
    })
  ))
