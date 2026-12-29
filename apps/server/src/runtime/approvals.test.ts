// Approvals bound to the action (spec 047 item 2): a decision applies only to the call it was drawn from.
import { expect, test } from "bun:test"
import { ApprovalNotFound, type ApprovalOutcome } from "@zorel/contracts/events"
import { Effect, Exit, Fiber, Layer } from "effect"
import { Audit } from "#server/access/audit"
import { Store } from "../db"
import { Secrets } from "../secrets"
import { ACTION_CHANGED, actionHash } from "./action-hash"
import { makeApprovals } from "./approvals"
import type { RuntimeCore } from "./core"

const layer = Layer.provideMerge(Audit.layer, Layer.provideMerge(Secrets.memory(), Store.layer(":memory:")))
const run = <A, E>(f: Effect.Effect<A, E, Store | Audit>) => Effect.runPromise(Effect.scoped(f).pipe(Effect.provide(layer)) as Effect.Effect<A>)

const setup = Effect.gen(function* () {
  const store = yield* Store
  const audit = yield* Audit
  const agent = yield* store.createAgent({ name: "Tester", instructions: "", model: "x/y" })
  const chat = yield* store.createChat({ projectId: null, agentIds: [agent.id], model: "x/y" })
  const turn = yield* store.enqueueTurn({ chatId: chat.id, agentId: agent.id, model: "x/y", clientId: null, depth: 0 })
  const noop = () => Effect.void
  const rt = { store, audit, nameOf: () => "Tester", publish: noop, announce: noop, setStatus: noop, backToWork: noop } as unknown as RuntimeCore
  return { store, audit, agent, chat, turn, approvals: makeApprovals(rt) }
})

type Mutate = (p: Record<string, unknown>) => void
const CASES: ReadonlyArray<readonly [string, Mutate, ApprovalOutcome, string | null]> = [
  ["same params approve", () => {}, "approved", null],
  ["a changed param refuses", (p) => { p.command = "rm -rf /" }, "denied", ACTION_CHANGED],
  ["a nested change refuses", (p) => { (p.opts as { env: { A: string } }).env.A = "2" }, "denied", ACTION_CHANGED],
  ["an added param refuses", (p) => { p.extra = true }, "denied", ACTION_CHANGED],
  ["a key reorder is the same action", (p) => { const o = p.opts as Record<string, unknown>; const env = o.env; delete o.env; o.env = env }, "approved", null]
]

for (const [name, mutate, expected, why] of CASES)
  test(`approval hash: ${name}`, () =>
    run(Effect.gen(function* () {
      const { store, chat, agent, turn, approvals } = yield* setup
      const params: Record<string, unknown> = { command: "ls", opts: { env: { A: "1" }, list: [1, 2] } }
      const fiber = yield* Effect.forkChild(approvals.waitFor(chat, turn, agent, undefined, { kind: "tool", tool: "t", summary: "s", args: "a", cwd: null, params }, null))
      while ((yield* store.openApprovals(chat.id)).length === 0) yield* Effect.sleep("5 millis")
      const [card] = yield* store.openApprovals(chat.id)
      mutate(params) // changed after the card was drawn, before the decision lands
      yield* approvals.decide(card!.id, "approved")
      const d = yield* Fiber.join(fiber)
      expect([d.outcome, d.reason]).toEqual([expected, why])
      const row = yield* store.approvalRow(card!.id)
      expect([row?.outcome, row?.reason, row?.decidedBy]).toEqual([expected, why, expected === "denied" ? "rule" : "user"]) // the stored row agrees with the decision
    })))

test("approval hash: canonical form (key order, nesting, arrays, unicode, undefined)", () => {
  const h = (p: unknown) => actionHash("t", p)
  expect(h({ a: 1, b: { c: [1, 2], d: "é" } })).toBe(h({ b: { d: "é", c: [1, 2] }, a: 1 }))
  expect(h({ a: 1, u: undefined })).toBe(h({ a: 1 }))
  expect(h({ a: [1, 2] })).not.toBe(h({ a: [2, 1] }))
  expect(h({ a: { b: 1 } })).not.toBe(h({ a: { b: 2 } }))
  expect(h({ a: null })).not.toBe(h({}))
  expect(actionHash("x", {})).not.toBe(actionHash("y", {}))
  expect(actionHash("x", {}, "s1:ana")).not.toBe(actionHash("x", {}, "s1:bia")) // a yes on one person's connection is not one on another's
  expect(actionHash("x", {}, "s1:ana")).not.toBe(actionHash("x", {}))
})

test("approval hash: a decide carrying another hash changes nothing; the card's own works", () =>
  run(Effect.gen(function* () {
    const { store, chat, agent, turn, approvals } = yield* setup
    const params = { command: "ls" }
    const fiber = yield* Effect.forkChild(approvals.waitFor(chat, turn, agent, undefined, { kind: "tool", tool: "t", summary: "s", args: "a", cwd: null, params }, null))
    while ((yield* store.openApprovals(chat.id)).length === 0) yield* Effect.sleep("5 millis")
    const [card] = yield* store.openApprovals(chat.id)
    expect(card!.actionHash).toBe(actionHash("t", params)) // the card carries its hash to the clients
    const stale = yield* Effect.exit(approvals.decide(card!.id, "approved", undefined, undefined, actionHash("t", { command: "rm" })))
    expect(Exit.isFailure(stale) && JSON.stringify(stale.cause)).toContain(ApprovalNotFound.name ?? "ApprovalNotFound")
    expect((yield* store.openApprovals(chat.id)).length).toBe(1) // still open
    yield* approvals.decide(card!.id, "approved", undefined, undefined, actionHash("t", params))
    expect((yield* Fiber.join(fiber)).outcome).toBe("approved")
  })))

test("approval hash: always saves the rule key, binds only the call, and a mismatch still refuses it", () =>
  run(Effect.gen(function* () {
    const { store, chat, agent, turn, approvals } = yield* setup
    const params = { q: 1 }
    const fiber = yield* Effect.forkChild(approvals.waitFor(chat, turn, agent, undefined, { kind: "tool", tool: "t", summary: "s", args: "a", cwd: null, params }, "srv:t"))
    while ((yield* store.openApprovals(chat.id)).length === 0) yield* Effect.sleep("5 millis")
    const [card] = yield* store.openApprovals(chat.id)
    params.q = 2
    yield* approvals.decide(card!.id, "always")
    expect((yield* Fiber.join(fiber)).outcome).toBe("denied") // this call changed
    expect((yield* store.agent(agent.id))!.permissions?.always ?? []).toContain("srv:t") // the rule is the person's choice (O5)
  })))

test("approval hash: a question has no hash, and an expired card still refuses", () =>
  run(Effect.gen(function* () {
    const { store, chat, agent, turn, approvals } = yield* setup
    const q = yield* Effect.forkChild(approvals.waitFor(chat, turn, agent, undefined, { kind: "question", tool: "ask", summary: "s", args: "{}", cwd: null, params: { x: 1 } }, null, "answer"))
    const t = yield* Effect.forkChild(approvals.waitFor(chat, turn, agent, undefined, { kind: "tool", tool: "t", summary: "s", args: "a", cwd: null, params: { x: 1 } }, null))
    while ((yield* store.openApprovals(chat.id)).length < 2) yield* Effect.sleep("5 millis")
    const open = yield* store.openApprovals(chat.id)
    const question = open.find((a) => a.kind === "question")!
    const call = open.find((a) => a.kind === "tool")!
    yield* approvals.decide(question.id, "approved", "yes")
    expect((yield* Fiber.join(q)).outcome).toBe("approved")
    yield* approvals.expire(chat.id, call.id)
    expect((yield* Fiber.join(t)).outcome).toBe("expired")
    yield* Effect.flip(approvals.decide(call.id, "approved")) // already closed: nothing to approve
  })))
