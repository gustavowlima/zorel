import { expect, test } from "bun:test"
import { failureCounter } from "./rate-limit.ts"

test("failureCounter blocks a key after its failures, per key, until the window passes", () => {
  const f = failureCounter(3, 1000)
  expect(f.blocked("a", 0)).toBe(false)
  for (let i = 0; i < 3; i++) f.failed("a", 10 + i)
  expect(f.blocked("a", 20)).toBe(true)
  expect(f.blocked("b", 20)).toBe(false)
  expect(f.blocked("a", 1011)).toBe(false) // the window ended
})
