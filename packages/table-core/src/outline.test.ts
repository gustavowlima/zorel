import { describe, expect, test } from "bun:test"
import { applyOps } from "./ops.ts"
import { readPage, renderTable } from "./outline.ts"
import { counter, sample } from "./test-helpers.ts"

const t = applyOps(sample(), Array.from({ length: 12 }, (_, i) => ({ op: "addRecord" as const, id: `r${i}`, cells: { Title: `row ${i}`, Status: i % 2 ? "Done" : "To do" } })), { idGen: counter("o") }).table

describe("outline", () => {
  test("renders the schema and records with select labels", () => {
    const text = renderTable(t)
    expect(text).toContain("12 records")
    expect(text).toContain("(select: ")
    expect(text).toContain("r1 | row 1 | Done |")
  })
  test("pages, and says how to continue", () => {
    expect(readPage(t, { limit: 5, offset: 10 }).records.map((r) => r.id)).toEqual(["r10", "r11"])
    expect(renderTable(t, { limit: 5 })).toContain("(more: call again with offset=5)")
  })
  test("an inline filter and sort use names and labels", () => {
    const p = readPage(t, { filter: [{ field: "status", op: "is", value: "done" }], sort: [{ field: "Title", dir: "desc" }], limit: 2 })
    expect([p.matched, p.total, p.records.map((r) => r.id)]).toEqual([6, 12, ["r9", "r7"]])
  })
  test("a bad view, field or value says why", () => {
    expect(() => readPage(t, { view: "nope" })).toThrow('no view "nope"')
    expect(() => readPage(t, { filter: [{ field: "Nope", op: "is", value: 1 }] })).toThrow('unknown field "Nope"')
    expect(() => readPage(t, { filter: [{ field: "Status", op: "is", value: "Blocked" }] })).toThrow("no option")
  })
  test("maxChars cuts with the offset to continue", () => expect(renderTable(t, { maxChars: 300 })).toContain("(cut: call again with offset="))
})
