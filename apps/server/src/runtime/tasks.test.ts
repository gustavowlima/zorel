import { expect, test } from "bun:test"
import { reportOutcome, reviewVerdict, subjectHash, TASK_TITLE_MAX, taskTitle } from "./tasks"

test("the report's Status line: plain, bold, capitalized, and nothing when it isn't there", () => {
  expect(reportOutcome("Status: done\nResult: ok")).toBe("done")
  expect(reportOutcome("**Status:** partial. Result: half")).toBe("partial")
  expect(reportOutcome("**Status**: blocked")).toBe("blocked")
  expect(reportOutcome("status: DONE")).toBe("done")
  expect(reportOutcome("Result: the status is done")).toBeNull() // not a line of its own
  expect(reportOutcome("Status: maybe")).toBeNull()
  expect(reportOutcome("")).toBeNull()
})

test("a hand-off's title is its first line, cut at 80 characters", () => {
  expect(taskTitle("  Add min() to sum.ts  \nmore detail below")).toBe("Add min() to sum.ts")
  expect(taskTitle("\n\nfirst real line")).toBe("first real line")
  const long = taskTitle("x".repeat(200))
  expect(long.length).toBe(TASK_TITLE_MAX)
  expect(long.endsWith("…")).toBe(true)
  expect(taskTitle("")).toBe("")
})



test("a review's verdict: read from its own line, the last one wins, anything unclear reads as none", () => {
  expect(reviewVerdict("Verdict: approved\nFindings: none")).toBe("approved")
  expect(reviewVerdict("**Verdict:** changes_requested")).toBe("changes_requested")
  expect(reviewVerdict("Verdict: changes requested")).toBe("changes_requested")
  expect(reviewVerdict("verdict: BLOCKED")).toBe("blocked")
  // An earlier quoted verdict does not override the closing one.
  expect(reviewVerdict("The author wrote:\n> Verdict: approved\n\nVerdict: changes_requested")).toBe("changes_requested")
  expect(reviewVerdict("I would approve this")).toBeNull() // no verdict line: not approved
  expect(reviewVerdict("The verdict: approved by me")).toBeNull() // not a line of its own
  expect(reviewVerdict("Verdict: maybe")).toBeNull()
  expect(reviewVerdict("")).toBeNull()
})

test("what was reviewed hashes by content, ignoring spacing", () => {
  expect(subjectHash("a  b\nc")).toBe(subjectHash(" a b c "))
  expect(subjectHash("a b c")).not.toBe(subjectHash("a b d"))
})
