import { expect, test } from "bun:test"
import { CHAIN_QUIET_MS, closeRoundPlan, MAX_CHAIN_TURNS, MAX_STALL, planChain, repliesRepeat } from "./chain-plan"

const lead = { id: "lead" }
const ana = { id: "ana" }
const bia = { id: "bia" }
const base = {
  from: lead, text: "@ana write the summary", named: [ana], calls: 0, round: undefined, afterMention: () => "write the summary",
  open: [], done: [], state: { spent: 0, stall: 0, since: 1 }, lastReplies: ["@ana write the summary"], now: 2
}

test("a hand-off runs as new work and opens a round", () => {
  const p = planChain(base)
  expect(p.run).toEqual([{ agent: ana, title: "write the summary" }])
  expect([p.opensRound, p.stop]).toEqual([true, undefined])
})

test("stops, in order of precedence", () => {
  const cases: Array<[string, Partial<typeof base>, string | undefined]> = [
    ["stall", { state: { spent: 0, stall: MAX_STALL, since: 1 } }, "stall"],
    ["same answer", { lastReplies: ["x", "X ", "x"] }, "same"],
    ["two hours", { now: 1 + CHAIN_QUIET_MS + 1 }, "time"],
    ["budget", { state: { spent: MAX_CHAIN_TURNS, stall: 0, since: 1 } }, "budget"],
    ["since unset never times out", { state: { spent: 0, stall: 0, since: 0 }, now: CHAIN_QUIET_MS * 2 }, undefined]
  ]
  for (const [name, over, stop] of cases) expect([name, planChain({ ...base, ...over }).stop]).toEqual([name, stop])
})

test("the same open or done work is a repeat; past the cap is dropped; calling the asker back covers the round", () => {
  const same = { agentId: "ana", byAgentId: "lead", title: "Write the summary" }
  expect(planChain({ ...base, open: [same] }).repeats).toEqual([ana])
  expect(planChain({ ...base, done: [same] }).repeats).toEqual([ana])
  const four = [ana, bia, { id: "c" }, { id: "d" }]
  expect(planChain({ ...base, named: four }).dropped).toEqual([{ id: "d" }])
  const answer = planChain({ ...base, from: ana, named: [lead], round: { askerId: "lead" } })
  expect([answer.covers, answer.opensRound, answer.run]).toEqual([true, false, [{ agent: lead, title: undefined }]])
})

test("a round's close wraps up unless covered or over budget", () => {
  expect(closeRoundPlan({ covered: false, progress: false }, 0)).toEqual({ wrapUp: true, overBudget: false })
  expect(closeRoundPlan({ covered: true, progress: false }, 0)).toEqual({ wrapUp: false, overBudget: false })
  expect(closeRoundPlan({ covered: false, progress: true }, MAX_CHAIN_TURNS)).toEqual({ wrapUp: false, overBudget: true })
  expect(repliesRepeat(["a", "b"], 3)).toBe(false)
})
