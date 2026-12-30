import { describe, expect, test } from "vitest"
import { resultOf } from "./routine-text"

const run = (createdAt: number, summary: string) => ({ createdAt, summary, outcome: "needs" })

describe("resultOf", () => {
  test("counts the newest runs that broke the same way, in a row", () => {
    const failed = "The run failed: no network"
    expect(resultOf([run(1, failed), run(4, failed), run(3, failed), run(2, "All good")])?.times).toBe(2)
    expect(resultOf([run(2, "All good"), run(1, failed)])?.times).toBe(0)
    expect(resultOf([])).toBeUndefined()
  })
})
