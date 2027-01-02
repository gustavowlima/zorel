// Spec 066: what a team did for one request: what is read, and only from chats the caller sees; then the pure rules of its parts.
import { expect, test } from "bun:test"
import { Effect } from "effect"
import { type Repository, Store, type TurnRow } from "#server/db"
import { buildTrace } from "./trace"
import { covered, partsOf, teamOf } from "./trace-team"

// Nina hands a part to Rafa, in a chat of its own, who hands one of it to Bia, in another.
const seeded = <A>(f: (made: { store: Repository; chats: string[]; agents: string[]; turns: TurnRow[] }) => Effect.Effect<A>) =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const store = yield* Store
    const [agents, chats, turns]: [string[], string[], TurnRow[]] = [[], [], []]
    for (const name of ["Nina", "Rafa", "Bia"]) agents.push((yield* store.createAgent({ name, instructions: "", model: "x/y" })).id)
    for (const [i, agentId] of agents.entries()) {
      chats.push((yield* store.createChat({ projectId: null, agentIds: [agentId], model: "x/y" })).id)
      if (i > 0) yield* store.createTask({ chatId: chats[i - 1]!, taskChatId: chats[i]!, agentId, byAgentId: agents[i - 1]!, title: `Part ${i}`, requestId: "asked" })
      turns.push(yield* store.enqueueTurn({ chatId: chats[i]!, agentId, model: "x/y", clientId: null, depth: 0, requestId: "asked" }))
      yield* store.enqueueTurn({ chatId: chats[i]!, agentId, model: "x/y", clientId: null, depth: 0, requestId: i > 0 ? null : "other" }) // a task's chat works on its task's request, whatever it was given
      yield* Effect.sleep("2 millis")
    }
    return yield* f({ store, chats, agents, turns })
  }).pipe(Effect.provide(Store.layer(":memory:")))))
const all = () => Effect.succeed(true)

test("a part of a part is under who asked for it, and the whole team is on one trace, each turn once", () =>
  seeded(({ store, agents: [nina, rafa, bia], turns: [asked, table, prices] }) => Effect.gen(function* () {
    const team = (yield* teamOf(store, asked!, all, Date.now()))!
    expect(team.parts.map((p) => [p.agentId, p.title, p.turnIds.length])).toEqual([[nina!, "", 1], [rafa!, "Part 1", 2], [bia!, "Part 2", 2]])
    expect(team.parts.map((p) => p.parentId)).toEqual([null, team.parts[0]!.id, team.parts[1]!.id])
    const ids = team.parts.flatMap((p) => p.turnIds)
    expect(new Set(ids).size).toBe(ids.length)
    const trace = buildTrace(asked!.id, team.turns, [], [], Date.now(), team)
    expect(trace.turns.map((t) => t.id).toSorted()).toEqual(ids.toSorted())
    const turn = (id: string) => trace.turns.find((t) => t.id === id)!
    expect(turn(table!.id)).toMatchObject({ askedBy: asked!.id, why: { kind: "asked", agentId: nina! } })
    expect(turn(prices!.id).askedBy).not.toBeNull()
    expect(trace.turns.filter((t) => t.goesOn)).toHaveLength(2)
  })))

test("a chat the caller can't see is left out with all that came of it; a task's own chat starts at that task", () =>
  seeded(({ store, chats, agents: [nina, rafa, bia], turns: [asked, table] }) => Effect.gen(function* () {
    const without = (hidden: string) => teamOf(store, asked!, (id) => Effect.succeed(id !== hidden), Date.now())
    const some = (yield* without(chats[2]!))!
    expect(some.parts.map((p) => p.agentId)).toEqual([nina!, rafa!])
    expect(some.turns.some((t) => t.chatId === chats[2])).toBe(false)
    // Without Rafa's chat there is no way down to Bia's either, and one agent alone is no team.
    expect(yield* without(chats[1]!)).toBeUndefined()
    const below = (yield* teamOf(store, table!, all, Date.now()))!
    expect(below.parts.map((p) => [p.agentId, p.parentId])).toEqual([[rafa!, null], [bia!, below.parts[0]!.id]])
  })))

const turn = (id: string, agentId: string, over: Partial<TurnRow> = {}) =>
  ({ id, chatId: "c", agentId, state: "completed", createdAt: 0, startedAt: 0, endedAt: 1000, cost: 1, inputTokens: 1, outputTokens: 1, taskId: null, roundOf: null, error: null, ...over }) as TurnRow
const task = (id: string, agentId: string, over: object = {}) =>
  ({ id, chatId: "c", taskChatId: null, agentId, byAgentId: "nina", title: id, detail: null, kind: "work", closed: null, outcome: null, checks: [], createdAt: 10, ...over }) as never
const parts = (turns: TurnRow[], tasks: never[] = [], replies: object[] = [], waiting: Array<{ chatId: string; agentId: string | null }> = []) =>
  partsOf({ chatId: "c", tasks, turns, replies: replies as never, waiting }, 9000).parts

test("by mention, an agent called twice is one part, under who called it, and a call back makes no circle", () => {
  const made = parts([
    turn("1", "nina"),
    turn("2", "rafa", { createdAt: 1, startedAt: 1000, endedAt: 3000, roundOf: "1", taskId: "Table" }),
    turn("3", "nina", { createdAt: 2, startedAt: 3000, endedAt: 4000, roundOf: "2" }),
    turn("4", "rafa", { createdAt: 3, startedAt: 2500, endedAt: null, state: "running", roundOf: "3" })
  ], [task("Table", "rafa")])
  expect(made.map((p) => [p.agentId, p.parentId, p.turnIds.length, p.cost])).toEqual([["nina", null, 2, 2], ["rafa", "c:nina", 2, 2]])
  expect(made[1]).toMatchObject({ title: "Table", state: "running", workedMs: 8000 }) // 1 s to 9 s, the overlap once
  expect(made[0]!.state).toBe("running") // what it asked for goes on
})

test("how a part stands: a goal is the lead's, a planned part is in line, then failed, stopped, partial and waiting", () => {
  const made = parts([turn("1", "nina")], [task("Launch", "nina", { checks: [{ text: "Live", proof: null }] }), task("Review it", "bento", { detail: "All of it" }), task("Gone", "bia", { closed: "dropped" })])
  expect(made.map((p) => [p.title, p.state])).toEqual([["Launch", "partial"], ["Review it", "queued"]])
  expect(made[0]!.checks).toHaveLength(1)
  expect(made[1]).toMatchObject({ detail: "All of it", workedMs: 0, cost: 0 })
  const own = (over: object, state: TurnRow["state"] = "completed") =>
    parts([turn("1", "nina"), turn("2", "rafa", { chatId: "r", createdAt: 20, state, error: state === "failed" ? "broke" : null })], [task("Table", "rafa", { taskChatId: "r", ...over })])[1]!
  expect(own({}, "failed")).toMatchObject({ state: "failed", error: "broke" })
  expect(own({ outcome: "blocked" }).state).toBe("failed")
  expect(own({}, "interrupted").state).toBe("stopped")
  expect(own({ outcome: "partial" }).state).toBe("partial")
  expect(parts([turn("1", "nina"), turn("2", "rafa", { chatId: "r", createdAt: 20 })], [task("Table", "rafa", { taskChatId: "r" })], [], [{ chatId: "r", agentId: null }]).map((p) => p.state)).toEqual(["running", "running"])
})

test("its last words and each file once; time spent at once counts once", () => {
  const change = (path: string, status: string) => ({ path, added: 1, removed: 0, status })
  const made = parts([turn("1", "nina"), turn("2", "rafa", { createdAt: 1, roundOf: "1" })], [], [{ turnId: "2", text: "First", changes: [change("a", "added")], steps: [{ tool: "zorel_sheet_edit", status: "ok", args: JSON.stringify({ artifact: "s1" }), result: "" }] }, { turnId: "2", text: "Last", changes: [change("a", "modified"), change("b", "deleted")], steps: [] }])
  expect(made[1]).toMatchObject({ result: "Last", artifacts: ["s1"] })
  expect(made[1]!.changes).toEqual([{ path: "a", added: 2, removed: 0, status: "added" }, { path: "b", added: 1, removed: 0, status: "deleted" }])
  expect(covered([[0, 10], [5, 8], [20, 30], [25, 40]])).toBe(30)
})
