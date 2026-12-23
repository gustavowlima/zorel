import { expect, test } from "vitest"
import { refsOf, spotAt } from "./formula-refs"

const names = (draft: string) => refsOf(draft).map((r) => draft.slice(r.from, r.to))

test("finds cells, ranges and other tabs, not functions, names or quoted text", () => {
  expect(names("=C6+$D$6")).toEqual(["C6", "$D$6"])
  expect(names('=SUM(A1:B3;Vendas!C2;\'Meu mês\'!D4)&"A1"')).toEqual(["A1:B3", "Vendas!C2", "'Meu mês'!D4"])
  expect(names("=LOG10(2)+ABC1D+A0")).toEqual([])
  expect(names("C6+D6")).toEqual([])
  expect(refsOf("=Vendas!C2")[0]).toMatchObject({ tab: "Vendas", rect: { r1: 1, c1: 2, r2: 1, c2: 2 } })
})

test("each cell has its own colour and keeps it when repeated", () => {
  const [a, b, again] = refsOf("=C6+D6*$C$6").map((r) => r.color)
  expect(a).not.toBe(b)
  expect(again).toBe(a)
})

test("a pick goes after an operator, over the reference under the caret, and nowhere else", () => {
  expect(spotAt("=", 1, "en")).toEqual({ from: 1, to: 1 })
  expect(spotAt("=C6+", 4, "en")).toEqual({ from: 4, to: 4 })
  expect(spotAt("=C6+D6", 6, "en")).toEqual({ from: 4, to: 6 })
  expect(spotAt("=SUM(A1, ", 9, "en")).toEqual({ from: 9, to: 9 })
  expect(spotAt("=1,", 3, "pt-BR")).toBeNull() // there the comma is the decimal mark
  expect(spotAt("=SOMA(A1;", 9, "pt-BR")).toEqual({ from: 9, to: 9 })
  for (const [text, caret] of [["12", 2], ["=5", 2], ['="a+', 4], ["=+5", 2], ["=C6", 0]] as const) expect(spotAt(text, caret, "en")).toBeNull()
})
