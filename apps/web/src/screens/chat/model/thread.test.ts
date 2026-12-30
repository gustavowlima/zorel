import { expect, test } from "vitest"
import { isAside, testCounts } from "./thread"

test("a short plain remark is an aside; anything to read is not", () => {
  expect(isAside("Let me look at the cart.")).toBe(true)
  expect(isAside("Here:\n\n- one\n- two")).toBe(false)
  expect(isAside("```sh\nls\n```")).toBe(false)
  expect(isAside("x".repeat(401))).toBe(false)
})

test("a test run states how many passed and failed; other commands state nothing", () => {
  expect(testCounts("bun test frete", " 5 pass\n 1 fail\n")).toEqual({ passed: 5, failed: 1 })
  expect(testCounts("vitest run", "Test Files  1 passed (1)\n     Tests  6 passed (6)")).toEqual({ passed: 6, failed: undefined })
  expect(testCounts("cat log.txt", "3 failed")).toEqual({})
})
