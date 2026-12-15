import { describe, expect, test } from "bun:test"
import { BORDER_IDS, PALETTE_IDS } from "@zorel/contracts/sheet"
import { formatCell, formatOfStyle, styleOfFormat } from "./format.ts"
import { applyOps } from "./ops.ts"
import { diffWorkbooks, outline } from "./outline.ts"
import { fromSnapshot, toSnapshot } from "./snapshot.ts"
import { BORDER_KINDS, PALETTE, parseStyle, patchStyle, styleId, withBorders } from "./style.ts"
import { at, book } from "./test-helpers.ts"
import { cellKey } from "./types.ts"

const sOf = (wb: ReturnType<typeof book>, row: number, col: number) => {
  const t = wb.tabs[wb.tabOrder[0]!]!
  return t.cells[cellKey(t.rows[row]!, t.cols[col]!)]?.s
}

describe("style ids", () => {
  test("equal styles have one id, whatever the order they were built in", () => {
    expect(styleId({ i: true, b: true, al: "center" })).toBe(styleId({ al: "center", b: true, i: true }))
    expect(styleId({ b: true, i: true, al: "center" })).toBe("b;i;al=center")
    expect(styleId({})).toBeUndefined()
  })
  test("round trip, and anything invalid is dropped", () => {
    const s = { b: true, u: true, tc: "red", fc: "blue", bd: "tb", f: "currency", d: 3 } as const
    expect(parseStyle(styleId(s))).toEqual(s)
    expect(parseStyle("b;al=diagonal;tc=#ff0000;d=99;f=bitcoin;zzz")).toEqual({ b: true, tc: "#ff0000" })
    expect(parseStyle("b;tc=chartreuse;fc=#12345;zzz")).toEqual({ b: true }) // an unknown id or a bad hex is dropped
    expect(parseStyle("f:percent")).toEqual({ f: "percent" }) // the first style ids still read
    expect(styleOfFormat("general")).toBeUndefined()
  })
  test("a custom hex colour is canonical, equal styles share one id, and old palette ids still read", () => {
    expect(styleId({ tc: "#ABC" as "#aabbcc", fc: "#A1B2C3" as "#a1b2c3" })).toBe("tc=#aabbcc;fc=#a1b2c3")
    expect(parseStyle("tc=#AABBCC;fc=blue")).toEqual({ tc: "#aabbcc", fc: "blue" })
    expect(patchStyle("b;tc=red", { tc: "#00ff00" })).toBe("b;tc=#00ff00")
    expect(patchStyle("tc=#00ff00", { tc: null })).toBeUndefined()
  })
  test("patch sets and clears fields", () => {
    expect(patchStyle("b", { i: true, al: "right" })).toBe("b;i;al=right")
    expect(patchStyle("b;i", { b: null, i: null })).toBeUndefined()
  })
  test("border edges", () => {
    const edge = { first: { r: true, c: true }, last: { r: false, c: false } }
    expect(withBorders(undefined, "outer", edge)).toBe("bd=tl")
    expect(withBorders("bd=tl", "bottom", { first: { r: false, c: false }, last: { r: true, c: false } })).toBe("bd=tbl")
    expect(withBorders("b;bd=tl", "none", edge)).toBe("b")
    expect(withBorders(undefined, "inner", edge)).toBe("bd=rb")
  })
  test("the contract lists are the core's", () => {
    expect([...PALETTE_IDS]).toEqual([...PALETTE])
    expect([...BORDER_IDS]).toEqual([...BORDER_KINDS])
  })
})

describe("format op with styles", () => {
  const wb = book({ A1: 1, A2: 2, B1: 3, B2: 4 })
  test("sets many fields on a range and keeps values", () => {
    const next = applyOps(wb, [{ op: "format", range: "A1:B2", bold: true, align: "center", textColor: "red", format: "currency", decimals: 1 }]).workbook
    expect(sOf(next, 1, 1)).toBe("b;al=center;tc=red;f=currency;d=1")
    expect(at(next, "B2")).toBe(4)
    expect(formatCell(1234.56, sOf(next, 0, 0), "en")).toBe("$1,234.6")
  })
  test("a hex text and fill colour are written as given (lowercase) and cleared by null", () => {
    const a = applyOps(wb, [{ op: "format", range: "A1", textColor: "#FF8800", fillColor: "#0af" }]).workbook
    expect(sOf(a, 0, 0)).toBe("tc=#ff8800;fc=#00aaff")
    expect(sOf(applyOps(a, [{ op: "format", range: "A1", textColor: null }]).workbook, 0, 0)).toBe("fc=#00aaff")
  })
  test("only the given fields change; false and null clear", () => {
    const a = applyOps(wb, [{ op: "format", range: "A1", bold: true, italic: true, fillColor: "blue" }]).workbook
    const b = applyOps(a, [{ op: "format", range: "A1", bold: false, fillColor: null }]).workbook
    expect(sOf(b, 0, 0)).toBe("i")
    expect(formatOfStyle(sOf(applyOps(b, [{ op: "format", range: "A1", format: "percent" }]).workbook, 0, 0))).toBe("percent")
  })
  test("borders are computed against the range", () => {
    const next = applyOps(wb, [{ op: "format", range: "A1:B2", borders: "outer" }]).workbook
    expect([sOf(next, 0, 0), sOf(next, 0, 1), sOf(next, 1, 0), sOf(next, 1, 1)]).toEqual(["bd=tl", "bd=tr", "bd=bl", "bd=rb"])
    const inner = applyOps(wb, [{ op: "format", range: "A1:B2", borders: "inner" }]).workbook
    expect(sOf(inner, 0, 0)).toBe("bd=rb")
    expect(sOf(inner, 1, 1)).toBe("bd=tl")
  })
  test("styles are diffed, listed in the outline and carried by snapshots", () => {
    const next = applyOps(wb, [{ op: "format", range: "A1", bold: true }]).workbook
    expect(diffWorkbooks(wb, next).changes.map((c) => c.a1)).toEqual(["A1"])
    expect(outline(next)[0]!.styled).toBe(1)
    const snap = toSnapshot(next)
    expect(snap.tabs[0]!.styles).toEqual({ "0,0": "b" })
    const back = fromSnapshot({ tabs: [{ ...snap.tabs[0]!, styles: { ...snap.tabs[0]!.styles, "0,1": "b;tc=#fff" } }] })
    expect(sOf(back, 0, 0)).toBe("b")
    expect(sOf(back, 0, 1)).toBe("b;tc=#ffffff") // a short hex is canonicalised
  })
})
