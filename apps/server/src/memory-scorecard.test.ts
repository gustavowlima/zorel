import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import { Store } from "./db.ts"
import { memoryScorecard, type ScorecardFact } from "./memory-scorecard.ts"

test("a fact carried and kept still counts as carried, with no friction", () => {
  const facts: ScorecardFact[] = [{ id: "a", state: "active", replaces: null }]
  const card = memoryScorecard([{ memoryIds: ["a"] }], facts)
  expect(card).toEqual({ replies: 1, factsPerReply: 1, facts: 1, removed: 0, corrected: 0, friction: 0 })
})

test("a carried fact the person removed is friction; a corrected one is counted as a correction", () => {
  const facts: ScorecardFact[] = [
    { id: "removed", state: "forgotten", replaces: null },
    { id: "old", state: "forgotten", replaces: null },
    { id: "new", state: "active", replaces: "old" }
  ]
  const replies = [{ memoryIds: ["removed", "old"] }, { memoryIds: ["new"] }]
  const card = memoryScorecard(replies, facts)
  expect(card.removed).toBe(1)
  expect(card.corrected).toBe(1)
  expect(card.facts).toBe(3)
  expect(card.friction).toBeCloseTo(2 / 3)
  expect(card.replies).toBe(2)
  expect(card.factsPerReply).toBe(1.5)
})

test("replies without facts don't count, and nothing carried gives zeros, not NaN", () => {
  expect(memoryScorecard([{ memoryIds: [] }], [])).toEqual({ replies: 0, factsPerReply: 0, facts: 0, removed: 0, corrected: 0, friction: 0 })
})

test("a correction undone (the old fact active again) is no friction", () => {
  const facts: ScorecardFact[] = [
    { id: "old", state: "active", replaces: null },
    { id: "new", state: "forgotten", replaces: "old" }
  ]
  expect(memoryScorecard([{ memoryIds: ["old"] }], facts).friction).toBe(0)
})

test("a reply keeps the facts its prompt carried in the database, and the client never receives them", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "zorel-scorecard-")), "zorel.db")
  const reply = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const r = yield* Store
        const chat = yield* r.createChat({ projectId: null, agentIds: [], model: "x/y" })
        return yield* r.addMessage({ chatId: chat.id, role: "assistant", agentId: null, text: "ok", model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0, memoryIds: ["f1", "f2"] })
      }).pipe(Effect.provide(Store.layer(path)))
    )
  )
  expect("memoryIds" in reply).toBe(false)
  const stored = new Database(path, { readonly: true }).query<{ memory_ids: string }, []>("select memory_ids from messages").all()
  expect(stored.map((row) => JSON.parse(row.memory_ids))).toEqual([["f1", "f2"]])
})
