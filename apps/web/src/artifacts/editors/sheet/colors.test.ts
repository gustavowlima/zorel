import { createWorkbook, patchStyle, type Workbook } from "@zorel/sheet-core"
import { expect, test } from "vitest"
import { customColors, cellAttrs } from "./cell-style"
import { PALETTE_ROW, patchOf, usedColors } from "./colors"

const withStyles = (...styles: Array<string | undefined>): Workbook => {
  const wb = createWorkbook()
  const tab = Object.values(wb.tabs)[0]!
  styles.forEach((s, i) => { tab.cells[`r${i}:c0`] = { v: i, ...(s ? { s } : {}) } })
  return wb
}

test("the colours used are the palette ids and hex of the cells, the most used first, per field", () => {
  const wb = withStyles(patchStyle(undefined, { tc: "red", fc: "#00aaff" }), patchStyle(undefined, { tc: "#ff8800" }), patchStyle(undefined, { tc: "#ff8800", b: true }), undefined)
  expect(usedColors(wb, "tc")).toEqual(["#ff8800", "red"])
  expect(usedColors(wb, "fc")).toEqual(["#00aaff"])
  expect(usedColors(createWorkbook(), "tc")).toEqual([])
})

test("none clears the field; any other swatch is written as it is", () => {
  expect(patchOf("tc", "none")).toEqual({ tc: null })
  expect(patchOf("fc", "#00aaff")).toEqual({ fc: "#00aaff" })
  expect(PALETTE_ROW[0]).toBe("none")
})

test("a custom colour is drawn through one variable; a palette id stays a data attribute", () => {
  expect(cellAttrs("tc=#ff8800;fc=blue")).toMatchObject({ "data-tc": "custom", "data-fc": "blue" })
  expect(customColors("tc=#ff8800;fc=blue")).toEqual({ "--sheet-tc": "#ff8800" })
  expect(customColors("fc=#00aaff")).toEqual({ "--sheet-fill": "#00aaff" })
  expect(customColors("tc=red")).toBeUndefined()
})
