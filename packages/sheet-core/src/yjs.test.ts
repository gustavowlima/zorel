import { expect, test } from "bun:test"
import * as Y from "yjs"
import { createWorkbook } from "./workbook.ts"
import { readWorkbook, updateOf, versionOf, writeCells, writeFreeze, writeWidth, writeWorkbook } from "./yjs.ts"
import type { Workbook } from "./types.ts"

const sample = (): Workbook => {
  const wb = createWorkbook()
  const tab = wb.tabs[wb.tabOrder[0]!]!
  tab.cells[`${tab.rows[0]}:${tab.cols[0]}`] = { v: 1 }
  return wb
}

test("a workbook round-trips through a doc, layout included", () => {
  const wb = sample()
  const tab = wb.tabs[wb.tabOrder[0]!]!
  tab.widths = { [tab.cols[1]!]: 200 }
  tab.freeze = { rows: 1, cols: 0 }
  const doc = new Y.Doc()
  writeWorkbook(doc, wb)
  expect(readWorkbook(doc)).toEqual(wb)
})

test("updateOf reproduces the workbook on another doc", () => {
  const wb = sample()
  const doc = new Y.Doc()
  Y.applyUpdate(doc, updateOf(wb))
  expect(readWorkbook(doc)).toEqual(wb)
})

test("widths and freeze are written alone, merge between peers, and reset", () => {
  const wb = sample()
  const [a, b] = [new Y.Doc(), new Y.Doc()]
  writeWorkbook(a, wb)
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  const tab = wb.tabs[wb.tabOrder[0]!]!
  writeWidth(a, tab.id, tab.cols[0]!, 150)
  writeWidth(b, tab.id, tab.cols[1]!, 90)
  writeFreeze(b, tab.id, { rows: 1, cols: 2 })
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  const read = readWorkbook(a).tabs[tab.id]!
  expect(read.widths).toEqual({ [tab.cols[0]!]: 150, [tab.cols[1]!]: 90 })
  expect(read.freeze).toEqual({ rows: 1, cols: 2 })
  expect(readWorkbook(b)).toEqual(readWorkbook(a))
  writeWidth(a, tab.id, tab.cols[0]!, null)
  writeFreeze(a, tab.id, { rows: 0, cols: 0 })
  const reset = readWorkbook(a).tabs[tab.id]!
  expect(reset.widths).toEqual({ [tab.cols[1]!]: 90 })
  expect(reset.freeze).toBeUndefined()
})

test("writing a workbook without layout keeps the layout in the doc", () => {
  const wb = sample()
  const doc = new Y.Doc()
  writeWorkbook(doc, wb)
  const tab = wb.tabs[wb.tabOrder[0]!]!
  writeWidth(doc, tab.id, tab.cols[0]!, 160)
  writeWorkbook(doc, wb)
  expect(readWorkbook(doc).tabs[tab.id]!.widths).toEqual({ [tab.cols[0]!]: 160 })
})

test("writeCells with null empties a cell and versionOf grows", () => {
  const wb = sample()
  const doc = new Y.Doc()
  writeWorkbook(doc, wb)
  const [tab] = [wb.tabs[wb.tabOrder[0]!]!]
  const key = `${tab.rows[0]}:${tab.cols[0]}`
  const v = versionOf(doc)
  writeCells(doc, tab.id, [[key, { v: 2 }]])
  expect(versionOf(doc)).toBeGreaterThan(v)
  writeCells(doc, tab.id, [[key, null]])
  expect(readWorkbook(doc).tabs[tab.id]!.cells[key]).toBeUndefined()
})

test("a styled cell survives the Y.Doc round trip", () => {
  const doc = new Y.Doc()
  const wb = createWorkbook({ rows: 3, cols: 3 })
  const tab = wb.tabs[wb.tabOrder[0]!]!
  tab.cells[`${tab.rows[0]}:${tab.cols[0]}`] = { v: 1, s: "b;tc=red" }
  writeWorkbook(doc, wb)
  expect(readWorkbook(doc).tabs[tab.id]!.cells[`${tab.rows[0]}:${tab.cols[0]}`]).toEqual({ v: 1, s: "b;tc=red" })
})
