import { describe, expect, test } from "vitest"
import { arrivalOf } from "./focus"

describe("deep link arrival", () => {
  test("page, block and section", () => {
    expect(arrivalOf({ page: "p2", block: "abc12345" })).toEqual({ page: "p2", block: "abc12345" })
    expect(arrivalOf({ section: "p3/s2" })).toEqual({ page: "p3", section: 2 })
    expect(arrivalOf({ section: "s0" })).toEqual({ section: 0 })
    expect(arrivalOf({ section: "weird" })).toEqual({})
    expect(arrivalOf({})).toEqual({})
  })
})
