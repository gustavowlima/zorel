import { expect, test } from "bun:test"
import { applyCommand, commit, diffBoards, emptyHistory, redo, undo } from "./index.ts"
import { demo, run } from "./test-helpers.ts"

test("undo and redo walk the stack and a new commit clears redo", () => {
  const a = demo()
  const b = run(a, [{ op: "update", id: "n1", text: "x" }])
  let h = commit(emptyHistory(), diffBoards("edit", a, b))
  const u = undo(h, b)!
  expect(u.board).toEqual(a)
  const r = redo(u.history, u.board)!
  expect(r.board).toEqual(b)
  h = commit(u.history, diffBoards("again", a, run(a, [{ op: "delete", ids: ["n2"] }])))
  expect(redo(h, a)).toBeNull()
  expect(undo(emptyHistory(), a)).toBeNull()
})

test("an empty diff is not an undo unit; z order is restored on undo of a delete", () => {
  const a = demo()
  expect(commit(emptyHistory(), diffBoards("none", a, a)).done).toHaveLength(0)
  const b = run(a, [{ op: "delete", ids: ["n1", "n3"] }])
  expect(applyCommand(b, { label: "u", changes: diffBoards("d", a, b).changes.map((c) => ({ ...c, before: c.after, after: c.before })) })).toEqual(a)
})
