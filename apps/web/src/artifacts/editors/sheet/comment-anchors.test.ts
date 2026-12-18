// Sheet comment anchors: ids, so an insert, a delete or a sort moves the target with the content; a deleted row, column or tab is gone.
import type { Thread } from "@zorel/client"
import { applyOps, createWorkbook, type Workbook } from "@zorel/sheet-core"
import { describe, expect, test } from "vitest"
import { anchorOf, goneThreads, labelOf, markersOf, placeOf, rankOf } from "./comment-anchors"

const book = (): Workbook => createWorkbook({ rows: 10, cols: 6 })
const tabOf = (wb: Workbook) => wb.tabs[wb.tabOrder[0]!]!
const thread = (id: string, anchor: Thread["anchor"], status: Thread["status"] = "open"): Thread => ({ id, artifact: "a", author: { kind: "person", id: "p" }, status, orphaned: false, createdAt: 1, lastAt: 1, rev: 1, count: 1, comments: [], anchor })
const act = (wb: Workbook, ...ops: Parameters<typeof applyOps>[1]) => applyOps(wb, ops).workbook

describe("sheet comment anchors", () => {
  test("a cell is one id each; a range adds the last row and column; the quote is cut to one line", () => {
    const wb = book()
    const tab = tabOf(wb)
    expect(anchorOf(tab, { r1: 3, c1: 1, r2: 3, c2: 1 }, "  Rev\n enue ")).toEqual({ kind: "sheet", v: 1, tab: tab.id, row: tab.rows[3], col: tab.cols[1], quote: "Rev enue" })
    expect(anchorOf(tab, { r1: 3, c1: 1, r2: 5, c2: 2 }, "")).toEqual({ kind: "sheet", v: 1, tab: tab.id, row: tab.rows[3], col: tab.cols[1], rowEnd: tab.rows[5], colEnd: tab.cols[2] })
    expect(anchorOf(tab, { r1: 99, c1: 0, r2: 99, c2: 0 }, "")).toBeNull()
  })

  test("an insert above moves the cell down, a delete of its row makes it gone", () => {
    const wb = book()
    const anchor = anchorOf(tabOf(wb), { r1: 3, c1: 1, r2: 3, c2: 1 }, "")!
    expect(labelOf(wb, anchor)).toBe("B4")
    const inserted = act(wb, { op: "insert_rows", tab: "Sheet1", at: 1, count: 2 })
    expect(placeOf(inserted, anchor)).toMatchObject({ r1: 5, c1: 1, r2: 5, c2: 1 })
    expect(labelOf(inserted, anchor)).toBe("B6")
    const deleted = act(inserted, { op: "delete_rows", tab: "Sheet1", at: 6, count: 1 })
    expect(placeOf(deleted, anchor)).toBeNull()
    expect(placeOf(act(wb, { op: "delete_cols", tab: "Sheet1", at: 2, count: 1 }), anchor)).toBeNull()
  })

  test("the tab is named in the label only when there are several; a deleted tab is gone", () => {
    let wb = book()
    const anchor = anchorOf(tabOf(wb), { r1: 0, c1: 0, r2: 1, c2: 1 }, "")!
    expect(labelOf(wb, anchor)).toBe("A1:B2")
    wb = act(wb, { op: "add_tab", name: "Costs" })
    expect(labelOf(wb, anchor)).toBe("Sheet1!A1:B2")
    expect(placeOf(act(wb, { op: "delete_tab", tab: "Sheet1" }), anchor)).toBeNull()
  })

  test("gone threads: only when the workbook has loaded, and only sheet anchors", () => {
    const wb = book()
    const tab = tabOf(wb)
    const live = thread("t1", anchorOf(tab, { r1: 0, c1: 0, r2: 0, c2: 0 }, "")!)
    const lost = thread("t2", { kind: "sheet", v: 1, tab: tab.id, row: "nope", col: tab.cols[0]! })
    const other = thread("t3", { kind: "board", v: 1, element: "e" })
    expect([...goneThreads([live, lost, other], wb)]).toEqual(["t2"])
    expect(goneThreads([lost], { tabOrder: [], tabs: {} }).size).toBe(0)
  })

  test("markers: one per cell on the tab, resolved ones only when shown or active, an open thread over a resolved one", () => {
    const wb = book()
    const tab = tabOf(wb)
    const at = (r: number) => anchorOf(tab, { r1: r, c1: 0, r2: r, c2: 0 }, "")!
    const threads = [thread("a", at(0)), thread("b", at(0), "resolved"), thread("c", at(1), "resolved"), thread("d", { ...at(2), tab: "other" })]
    expect(markersOf(threads, wb, tab.id, false, null).map((k) => [k.thread, k.cell])).toEqual([["a", "A1"]])
    expect(markersOf(threads, wb, tab.id, true, null).map((k) => k.thread).sort()).toEqual(["a", "c"])
    expect(markersOf(threads, wb, tab.id, false, "c").map((k) => k.thread).sort()).toEqual(["a", "c"])
    expect(markersOf(threads, wb, tab.id, true, "b").find((k) => k.cell === "A1")?.thread).toBe("b")
  })

  test("reading order runs tab by tab, row by row", () => {
    const wb = act(book(), { op: "add_tab", name: "Costs" })
    const [first, second] = wb.tabOrder.map((id) => wb.tabs[id]!)
    const a = anchorOf(first!, { r1: 5, c1: 0, r2: 5, c2: 0 }, "")!
    const b = anchorOf(first!, { r1: 5, c1: 3, r2: 5, c2: 3 }, "")!
    const c = anchorOf(second!, { r1: 0, c1: 0, r2: 0, c2: 0 }, "")!
    expect([rankOf(wb, a)!, rankOf(wb, b)!, rankOf(wb, c)!]).toEqual([...[rankOf(wb, a)!, rankOf(wb, b)!, rankOf(wb, c)!]].sort((x, y) => x - y))
    expect(rankOf(wb, a)).toBeLessThan(rankOf(wb, c)!)
  })
})
