// Whose a learned fact is: everyone's ("user"), or the notes of the agent that alone needs it. The model says which
// (CONSOLIDATION_SYSTEM); these check what is kept for each answer, and what is done when it isn't clear whose.
import { expect, test } from "bun:test"
import { Effect, Layer, Stream } from "effect"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { consolidate } from "./chat"
import { DataDir } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { Engines } from "#server/engines"

const says = (memories: ReadonlyArray<{ scope: string; text: string; evidence: number[] }>) =>
  Layer.succeed(Engines, { run: () => Stream.make({ type: "text", delta: JSON.stringify({ summary: "S", memories }) }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } }) } as never)

/** The scopes kept, by name, after a chat where the person speaks and `replies` (by position) answers. */
const learn = (memory: { scope: string; text: string }, names: string[], replies: number[]) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const store = yield* Store
      const agents = yield* Effect.forEach(names, (name) => store.createAgent({ name, instructions: "", model: "x/y" }))
      const chat = yield* store.createChat({ projectId: null, agentIds: agents.map((a) => a.id), model: "x/y" })
      const say = (role: "user" | "assistant", text: string, agentId: string | null) =>
        Effect.andThen(Effect.sleep("2 millis"), store.addMessage({ chatId: chat.id, role, agentId, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0 }))
      yield* say("user", memory.text, null)
      yield* Effect.forEach(replies, (at) => say("assistant", "Understood.", agents[at]!.id))
      yield* consolidate(chat.id, "all")
      return (yield* store.memories()).map((m) => agents.find((a) => m.scope === `agent:${a.id}`)?.name ?? m.scope)
    }).pipe(Effect.provide(Layer.mergeAll(Store.layer(":memory:"), says([{ ...memory, evidence: [1] }]), DataDir.layer(mkdtempSync(join(tmpdir(), "zorel-owner-"))))))
  )

test("a preference of the person stays about them, whoever replied", async () => {
  expect(await learn({ scope: "user", text: "Prefers short answers" }, ["Lead", "Reviewer"], [1])).toEqual(["user"])
})

test("what only one agent needs goes to the agent that was asked, not to the lead", async () => {
  expect(await learn({ scope: "agent", text: "Reviews start with the riskiest file" }, ["Lead", "Reviewer"], [1])).toEqual(["Reviewer"])
  expect(await learn({ scope: "agent", text: "Reviews start with the riskiest file" }, ["Reviewer"], [])).toEqual(["Reviewer"]) // alone: no doubt whose
})

test("one agent's, but no telling whose: it stays where every agent sees it", async () => {
  expect(await learn({ scope: "agent", text: "Reviews start with the riskiest file" }, ["Lead", "Reviewer"], [])).toEqual(["user"])
})
