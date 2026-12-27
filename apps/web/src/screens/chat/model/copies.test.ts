import { expect, test } from "vitest"
import { shownCopies } from "@zorel/client"

const worktrees = { a1: { branch: "zorel/ana" }, a2: { branch: "zorel/rex" } }
const name = (id: string) => ({ a1: "Ana", a2: "Rex" })[id] ?? id

test("a copy waits while its owner works in the chat and shows after", () => {
  expect(shownCopies(worktrees, ["a1"], name).map((c) => c.agentId)).toEqual(["a2"])
  expect(shownCopies(worktrees, [], name).map((c) => c.agentId)).toEqual(["a1", "a2"])
})

test("another agent at work does not hold the copy back, and copies are ordered by name", () => {
  expect(shownCopies({ a2: { branch: "b" }, a1: { branch: "a" } }, ["a3"], name).map((c) => c.name)).toEqual(["Ana", "Rex"])
})

test("a part about to join by itself asks nothing", () => {
  expect(shownCopies({ a1: { branch: "a", ready: true } }, [], name)).toEqual([])
})

test("no copies, nothing to show", () => {
  expect(shownCopies({}, [], name)).toEqual([])
})
