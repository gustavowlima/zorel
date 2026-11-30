import { expect, test } from "vitest"
import { due, EVERY_MS } from "./activity"

test("the first ping is always due, then one every ten minutes", () => {
  expect(due(undefined, 5)).toBe(true)
  expect(due(1000, 1000 + EVERY_MS - 1)).toBe(false)
  expect(due(1000, 1000 + EVERY_MS)).toBe(true)
})
