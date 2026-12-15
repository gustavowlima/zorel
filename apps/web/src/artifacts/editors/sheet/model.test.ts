import { createWorkbook } from "@zorel/sheet-core"
import { describe, expect, test } from "vitest"
import * as Y from "yjs"
import { writeWorkbook } from "./live-doc"
import { SheetModel } from "./model"

function open(language: "en" | "pt-BR" = "en") {
  const doc = new Y.Doc()
  writeWorkbook(doc, createWorkbook({ rows: 30, cols: 10 }), "seed")
  const model = new SheetModel(doc, () => language)
  return { doc, model, tab: () => model.tabOrFirst(null) }
}
const text = (m: SheetModel, a1: string) => {
  const tab = m.tabOrFirst(null)
  const col = a1.charCodeAt(0) - 65, row = Number(a1.slice(1)) - 1
  return m.view(tab, row, col)?.text ?? ""
}
const set = (m: SheetModel, a1: string, value: string) => m.setText(m.tabOrFirst(null), Number(a1.slice(1)) - 1, a1.charCodeAt(0) - 65, value)

test("typing a number and a formula shows computed values and keeps the formula to edit", () => {
  const { model } = open()
  set(model, "A1", "2")
  set(model, "A2", "3")
  set(model, "A3", "=SUM(A1:A2)")
  expect(text(model, "A3")).toBe("5")
  expect(model.raw(model.tabOrFirst(null), 2, 0)).toBe("=SUM(A1:A2)")
  set(model, "A1", "10") // a patched cell re-evaluates what reads it
  expect(text(model, "A3")).toBe("13")
})

test("pt-BR: SOMA, ; and the decimal comma are read and shown back", () => {
  const { model } = open("pt-BR")
  set(model, "A1", "1,5")
  set(model, "A2", "=SOMA(A1;2)")
  expect(text(model, "A2")).toBe("3,5")
  expect(model.raw(model.tabOrFirst(null), 1, 0)).toBe("=SOMA(A1;2)")
})

test("a formula that does not parse is refused and nothing is written", () => {
  const { model } = open()
  expect(set(model, "A1", "=SUM(")).toBe(false)
  expect(text(model, "A1")).toBe("")
})

test("unchanged text is not written again (a text that looks like a number stays text)", () => {
  const { model, doc } = open()
  set(model, "B1", "007")
  const before = Y.encodeStateVector(doc).length
  set(model, "B1", "007")
  expect(Y.encodeStateVector(doc).length).toBe(before)
})

test("undo and redo step back through our own edits only", () => {
  const { model, doc } = open()
  set(model, "A1", "1")
  const remote = new Y.Doc()
  Y.applyUpdate(remote, Y.encodeStateAsUpdate(doc))
  const other = new SheetModel(remote, () => "en")
  set(other, "B1", "9")
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(remote))
  expect(text(model, "B1")).toBe("9") // a remote change shows without a reload
  model.undo()
  expect(text(model, "A1")).toBe("")
  expect(text(model, "B1")).toBe("9")
  model.redo()
  expect(text(model, "A1")).toBe("1")
})

test("fill repeats and moves relative references like the fill handle", () => {
  const { model } = open()
  const tab = model.tabOrFirst(null)
  set(model, "A1", "1")
  set(model, "B1", "=A1*2")
  model.fill(tab, { r1: 0, c1: 1, r2: 0, c2: 1 }, { r1: 0, c1: 1, r2: 3, c2: 1 })
  expect(text(model, "B4")).toBe("0") // =A4*2, A4 is empty
  set(model, "A4", "5")
  expect(text(model, "B4")).toBe("10")
  expect(model.raw(tab, 3, 1)).toBe("=A4*2")
  model.fill(tab, { r1: 0, c1: 0, r2: 0, c2: 0 }, { r1: 0, c1: 0, r2: 0, c2: 2 })
  expect(text(model, "C1")).toBe("1")
})

test("copy gives tab-separated shown values and paste types them like a person", () => {
  const { model } = open()
  const tab = model.tabOrFirst(null)
  model.paste(tab, 0, 0, "a\t2\r\nb\t=B1*3\r\n")
  expect(text(model, "B2")).toBe("6")
  expect(model.copyText(tab, { r1: 0, c1: 0, r2: 1, c2: 1 })).toBe("a\t2\nb\t6")
})

test("paste past the edge grows the sheet in one undo step, up to the limits", () => {
  const { model } = open()
  const tab = model.tabOrFirst(null)
  const [rows, cols] = [tab.rows.length, tab.cols.length]
  const text = Array.from({ length: rows + 50 }, (_, r) => Array.from({ length: cols + 3 }, (_, c) => `${r}-${c}`).join("\t")).join("\n")
  const at = model.paste(tab, 0, 0, text)
  const grown = model.tabOrFirst(null)
  expect(at).toEqual({ r1: 0, c1: 0, r2: rows + 49, c2: cols + 2 })
  expect([grown.rows.length, grown.cols.length]).toEqual([rows + 50, cols + 3])
  expect(text_(model, grown, rows + 49, cols + 2)).toBe(`${rows + 49}-${cols + 2}`)
  model.undo()
  expect(model.tabOrFirst(null).rows.length).toBe(rows)
})

test("a leading apostrophe makes text: '05 stays 05, the formula bar gets the prefix back", () => {
  const { model } = open()
  const tab = model.tabOrFirst(null)
  set(model, "A1", "'05")
  expect(text(model, "A1")).toBe("05")
  expect(model.cellAt(tab, 0, 0)).toEqual({ v: "05" })
  expect(model.raw(tab, 0, 0)).toBe("'05")
  model.paste(tab, 1, 0, "'=A1\t'12")
  expect(text(model, "A2")).toBe("=A1")
  expect(text(model, "B2")).toBe("12")
  expect(model.raw(tab, 1, 0)).toBe("'=A1")
  set(model, "A3", "plain")
  expect(model.raw(tab, 2, 0)).toBe("plain")
})

test("clear keeps the format; set format shows it", () => {
  const { model } = open()
  const tab = model.tabOrFirst(null)
  set(model, "A1", "0.5")
  model.setFormat(tab, { r1: 0, c1: 0, r2: 0, c2: 0 }, "percent")
  expect(text(model, "A1")).toBe("50.00%")
  model.clear(tab, { r1: 0, c1: 0, r2: 0, c2: 0 })
  expect(model.cellAt(tab, 0, 0)).toEqual({ s: "f=percent" })
})

test("inserting a row keeps a formula pointing at its cell; deleting it gives #REF!", () => {
  const { model } = open()
  set(model, "A2", "4")
  set(model, "B1", "=A2")
  expect(model.structure([{ op: "insert_rows", tab: "Sheet1", at: 1, count: 2 }])).toBeNull()
  expect(text(model, "B3")).toBe("4")
  expect(model.structure([{ op: "delete_rows", tab: "Sheet1", at: 4, count: 1 }])).toBeNull()
  expect(text(model, "B3")).toBe("#REF!")
})

test("a structural change that fails says why and changes nothing", () => {
  const { model } = open()
  expect(model.structure([{ op: "delete_tab", tab: "Sheet1" }])).toMatch(/at least one tab/)
  expect(model.wb.tabOrder).toHaveLength(1)
})

test("2,000 x 100: opening, one edit and drawing a window stay inside a budget", () => {
  const doc = new Y.Doc()
  const wb = createWorkbook({ rows: 2000, cols: 100 })
  const tab = wb.tabs[wb.tabOrder[0]!]!
  for (let r = 0; r < 2000; r++) for (let c = 0; c < 100; c++) tab.cells[`${tab.rows[r]}:${tab.cols[c]}`] = c === 5 && r > 0 ? { f: `A${r}+1` } : { v: r * c }
  const written = performance.now()
  writeWorkbook(doc, wb)
  const opened = performance.now()
  const model = new SheetModel(doc, () => "en")
  const loaded = performance.now()
  const t = model.tabOrFirst(null)
  for (let pass = 0; pass < 20; pass++) for (let r = 900; r < 945; r++) for (let c = 0; c < 18; c++) model.view(t, r, c)
  const drawn = performance.now()
  set(model, "A1", "7")
  const edited = performance.now()
  console.log(`2000x100 (200k cells): write doc ${(opened - written).toFixed(0)} ms, load model ${(loaded - opened).toFixed(0)} ms, 20 windows of 45x18 ${(drawn - loaded).toFixed(1)} ms, one edit ${(edited - drawn).toFixed(1)} ms`)
  expect(loaded - opened).toBeLessThan(4000) // wall clock: ~1 s alone, slower while 200 other jsdom files run in parallel
  expect((drawn - loaded) / 20).toBeLessThan(16) // one window well inside a 60 fps frame
  expect(edited - drawn).toBeLessThan(100)
})

const fillOf = (m: SheetModel, from: [number, number, number, number], to: [number, number, number, number]) => {
  const rect = ([r1, c1, r2, c2]: number[]) => ({ r1: r1!, c1: c1!, r2: r2!, c2: c2! })
  m.fill(m.tabOrFirst(null), rect(from), rect(to))
}

test("fill continues a number series down, up and right; one number or text repeats", () => {
  const { model } = open()
  set(model, "A1", "1"); set(model, "A2", "2")
  fillOf(model, [0, 0, 1, 0], [0, 0, 4, 0])
  expect([1, 2, 3, 4, 5].map((r) => text(model, `A${r}`))).toEqual(["1", "2", "3", "4", "5"])
  set(model, "C6", "10"); set(model, "C7", "20")
  fillOf(model, [5, 2, 6, 2], [3, 2, 6, 2]) // up: 0, -10 ... above 10
  expect([4, 5].map((r) => text(model, `C${r}`))).toEqual(["-10", "0"])
  set(model, "A10", "5"); set(model, "B10", "8")
  fillOf(model, [9, 0, 9, 1], [9, 0, 9, 4])
  expect(["A", "B", "C", "D", "E"].map((c) => text(model, `${c}10`))).toEqual(["5", "8", "11", "14", "17"])
  set(model, "E1", "7")
  fillOf(model, [0, 4, 0, 4], [0, 4, 2, 4])
  expect([text(model, "E2"), text(model, "E3")]).toEqual(["7", "7"])
  set(model, "F1", "a"); set(model, "F2", "b")
  fillOf(model, [0, 5, 1, 5], [0, 5, 3, 5])
  expect([text(model, "F3"), text(model, "F4")]).toEqual(["a", "b"])
})

test("fill of two columns of numbers runs each as its own series; formulas still repeat shifted", () => {
  const { model } = open()
  set(model, "A1", "1"); set(model, "A2", "2"); set(model, "B1", "100"); set(model, "B2", "50")
  fillOf(model, [0, 0, 1, 1], [0, 0, 3, 1])
  expect([text(model, "A4"), text(model, "B4")]).toEqual(["4", "-50"])
  set(model, "D1", "=A1*2"); set(model, "D2", "=A2*2")
  fillOf(model, [0, 3, 1, 3], [0, 3, 3, 3])
  expect([text(model, "D3"), text(model, "D4")]).toEqual(["6", "8"]) // formulas are not series: they repeat, shifted
})

test("a width and a freeze are written to the doc, reach another model, and undo", () => {
  const { doc, model, tab } = open()
  const other = new SheetModel(doc, () => "en")
  const rev = other.revision
  model.setWidth(tab(), 1, 220)
  model.setFreeze(tab(), { rows: 1, cols: 2 })
  expect(other.tabOrFirst(null).widths).toEqual({ [tab().cols[1]!]: 220 })
  expect(other.tabOrFirst(null).freeze).toEqual({ rows: 1, cols: 2 })
  expect(other.revision).toBeGreaterThan(rev)
  set(model, "A1", "9") // the engine survived the layout change
  expect(text(other, "A1")).toBe("9")
  model.undo() // the cell
  model.undo() // the freeze
  expect(other.tabOrFirst(null).freeze).toBeUndefined()
  expect(other.tabOrFirst(null).widths).toEqual({ [tab().cols[1]!]: 220 })
  model.setWidth(tab(), 1, null)
  expect(other.tabOrFirst(null).widths).toBeUndefined()
})

const text_ = (model: SheetModel, tab: Parameters<SheetModel["view"]>[0], r: number, c: number) => model.view(tab, r, c)?.text

describe("styles in the model", () => {
  const set = () => {
    const doc = new Y.Doc()
    writeWorkbook(doc, createWorkbook({ rows: 6, cols: 4 }), "seed")
    const model = new SheetModel(doc, () => "en")
    return { model, tab: () => model.tabOrFirst(null) }
  }
  test("a style change on a range is one undo step and keeps values; a styled empty cell has a view", () => {
    const { model, tab } = set()
    model.setText(tab(), 0, 0, "5")
    model.setStyle(tab(), { r1: 0, c1: 0, r2: 1, c2: 1 }, { b: true, fc: "red" })
    expect(model.styleAt(tab(), 1, 1)).toEqual({ b: true, fc: "red" })
    expect(model.view(tab(), 1, 1)).toEqual({ text: "", kind: "text", s: "b;fc=red" })
    expect(model.view(tab(), 0, 0)?.text).toBe("5")
    model.undo()
    expect(model.styleAt(tab(), 1, 1)).toEqual({})
    expect(model.cellAt(tab(), 0, 0)?.v).toBe(5)
  })
  test("clearStyle drops every style but not the values; fill copies styles", () => {
    const { model, tab } = set()
    model.setText(tab(), 0, 0, "5")
    model.setStyle(tab(), { r1: 0, c1: 0, r2: 0, c2: 0 }, { i: true })
    model.fill(tab(), { r1: 0, c1: 0, r2: 0, c2: 0 }, { r1: 0, c1: 0, r2: 2, c2: 0 })
    expect(model.styleAt(tab(), 2, 0)).toEqual({ i: true })
    model.clearStyle(tab(), { r1: 0, c1: 0, r2: 2, c2: 0 })
    expect(model.styleAt(tab(), 2, 0)).toEqual({})
    expect(model.cellAt(tab(), 0, 0)?.v).toBe(5)
  })
  test("an in-app paste carries styles, a plain-text paste keeps the target's", () => {
    const { model, tab } = set()
    model.setText(tab(), 0, 0, "7")
    model.setStyle(tab(), { r1: 0, c1: 0, r2: 0, c2: 0 }, { b: true })
    model.setStyle(tab(), { r1: 3, c1: 0, r2: 3, c2: 0 }, { u: true })
    model.paste(tab(), 3, 0, "7", [["b"]])
    expect(model.styleAt(tab(), 3, 0)).toEqual({ b: true })
    model.setStyle(tab(), { r1: 4, c1: 0, r2: 4, c2: 0 }, { u: true })
    model.paste(tab(), 4, 0, "7")
    expect(model.styleAt(tab(), 4, 0)).toEqual({ u: true })
  })
})
