import { expect, test } from "bun:test"
import { beginNotes, notesStatus } from "./generate"

test("one run per meeting: a second begin is refused until the first ends", () => {
  expect(notesStatus("m1")).toBeUndefined()
  expect(beginNotes("m1")).toBe(true)
  expect(notesStatus("m1")).toBe("generating")
  expect(beginNotes("m1")).toBe(false)
  expect(beginNotes("m2")).toBe(true)
})
