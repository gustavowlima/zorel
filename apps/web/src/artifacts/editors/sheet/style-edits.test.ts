import { expect, test } from "vitest"
import { decimalsPatch, decimalsShown, toggled } from "./style-edits"

test("a flag flips against the active cell", () => {
  expect(toggled({}, "b")).toEqual({ b: true })
  expect(toggled({ b: true }, "b")).toEqual({ b: null })
})

test("decimals move from the format's default or from what a plain number shows", () => {
  expect(decimalsPatch({ f: "currency" }, 1)).toEqual({ d: 3 })
  expect(decimalsPatch({ f: "percent", d: 0 }, -1)).toBeNull()
  expect(decimalsPatch({}, 1, 1)).toEqual({ d: 2 })
  expect(decimalsPatch({ d: 10 }, 1)).toBeNull()
  expect(decimalsPatch({ f: "date" }, 1)).toBeNull()
})

test("decimals shown by a text", () => {
  expect(decimalsShown("1,25", ",")).toBe(2)
  expect(decimalsShown("1.234", ",")).toBe(0)
  expect(decimalsShown("12", ".")).toBe(0)
})
