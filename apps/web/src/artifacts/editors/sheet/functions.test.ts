import { expect, test } from "vitest"
import { formulaText, placeFunctions } from "./functions"

const none = () => false
test("a block gets one formula under each column", () => {
  const out = placeFunctions({ r1: 0, c1: 0, r2: 4, c2: 1 }, none, 26)
  expect(out.map((p) => p.at)).toEqual([{ r: 5, c: 0 }, { r: 5, c: 1 }])
  expect(formulaText("SUM", out[1]!.range, "en")).toBe("=SUM(B1:B5)")
})
test("a row gets one formula to its right, none at the edge", () => {
  expect(placeFunctions({ r1: 2, c1: 0, r2: 2, c2: 3 }, none, 26)[0]!.at).toEqual({ r: 2, c: 4 })
  expect(placeFunctions({ r1: 2, c1: 0, r2: 2, c2: 25 }, none, 26)).toEqual([])
})
test("a single cell takes the numbers above, else the ones to its left, else nothing", () => {
  const above = (r: number, c: number) => c === 0 && r < 3
  expect(placeFunctions({ r1: 3, c1: 0, r2: 3, c2: 0 }, above, 26)[0]!.range).toEqual({ r1: 0, c1: 0, r2: 2, c2: 0 })
  const left = (r: number, c: number) => r === 1 && c < 2
  expect(placeFunctions({ r1: 1, c1: 2, r2: 1, c2: 2 }, left, 26)[0]!.range).toEqual({ r1: 1, c1: 0, r2: 1, c2: 1 })
  expect(placeFunctions({ r1: 1, c1: 2, r2: 1, c2: 2 }, none, 26)).toEqual([])
})
test("the formula is written in the person's language", () => {
  expect(formulaText("AVERAGE", { r1: 0, c1: 0, r2: 4, c2: 0 }, "pt-BR")).toBe("=MÉDIA(A1:A5)")
  expect(formulaText("COUNT", { r1: 0, c1: 0, r2: 0, c2: 0 }, "pt-BR")).toBe("=CONT.NÚM(A1)")
})
