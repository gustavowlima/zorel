import { expect, test } from "bun:test"
import { matchTyped, stepIndex } from "./use-list-navigation.ts"

const labels = ["Alpha", null, "Beta", "Berry"]
test("arrows wrap and skip rows that cannot be picked", () => {
  expect(stepIndex("ArrowDown", 0, labels)).toBe(2)
  expect(stepIndex("ArrowDown", 3, labels)).toBe(0)
  expect(stepIndex("ArrowUp", 0, labels)).toBe(3)
  expect(stepIndex("ArrowUp", 2, labels)).toBe(0)
})
test("Home and End go to the first and last pickable row; other keys do nothing", () => {
  expect(stepIndex("Home", 3, labels)).toBe(0)
  expect(stepIndex("End", 0, labels)).toBe(3)
  expect(stepIndex("x", 0, labels)).toBe(-1)
  expect(stepIndex("ArrowDown", 0, [null])).toBe(-1)
})
test("typing finds the next row that starts with it, wrapping", () => {
  expect(matchTyped("b", 0, labels)).toBe(2)
  expect(matchTyped("b", 2, labels)).toBe(3)
  expect(matchTyped("be", 3, labels)).toBe(2)
  expect(matchTyped("z", 0, labels)).toBe(-1)
})
