import { expect, test } from "bun:test"
import { reportOutcome, TASK_TITLE_MAX, taskTitle } from "./tasks.ts"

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


