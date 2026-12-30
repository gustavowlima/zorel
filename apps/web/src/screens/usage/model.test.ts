import { expect, test } from "vitest"
import { forecast } from "./model"

test("the forecast follows the finished days, widens with time and never goes below what is already spent", () => {
  expect(forecast([2, 2, 2, 0], 2)).toEqual({ mid: [6, 8, 10], low: [6, 8, 10], high: [6, 8, 10] }) // today is still open: it does not pull the average down
  const wild = forecast([0, 9, 0, 1], 3)!
  expect(wild.low.every((v) => v >= 10)).toBe(true)
  expect(wild.high[3]! - wild.mid[3]!).toBeGreaterThan(wild.high[1]! - wild.mid[1]!)
  expect(forecast([5, 5])).toBeUndefined()
  expect(forecast([0, 0, 0, 0])).toBeUndefined()
})
