import { describe, expect, test } from "bun:test"
import { applyOps } from "./ops.ts"
import { CURRENT_VERSION, FORMAT, MIGRATIONS, parseTable, serialize, TableFormatError } from "./json.ts"
import { counter, sample } from "./test-helpers.ts"

const filled = () =>
  applyOps(sample(), [
    { op: "addRecord", id: "r1", cells: { Date: "2026-01-02", Title: "one", Status: "Done" } },
    { op: "addRecord", id: "r2", cells: { Title: "two" } },
    { op: "setView", filter: [{ field: "Status", op: "isNot", value: "Done" }], sort: [{ field: "Title", dir: "asc" }], widths: { Title: 240 } }
  ], { idGen: counter("x"), now: 5, by: "person:p" }).table

describe("zorel-table json", () => {
  test("one record per line, fixed key order, cells in field order", () => {
    const text = serialize(filled())
    const lines = text.split("\n")
    expect(lines.filter((l) => l.startsWith('  {"id":"r'))).toHaveLength(2)
    expect(lines[1]).toBe('  {"id":"r1","createdAt":5,"createdBy":"person:p","cells":{"s2":"one","s3":"s7","s4":"2026-01-02"}},')
    expect(text.startsWith(`{"format":"${FORMAT}","version":${CURRENT_VERSION},"fields":[`)).toBe(true)
  })
  test("round trip is byte-stable and equal", () => {
    const t = filled()
    const text = serialize(t)
    const back = parseTable(text)
    expect(back.readOnly).toBe(false)
    expect(back.table).toEqual(t)
    expect(serialize(back.table)).toBe(text)
  })
  test("cell insertion order does not change the bytes", () => {
    const t = filled()
    const r = t.records[0]!
    const shuffled = structuredClone(t)
    shuffled.records[0]!.cells = Object.fromEntries(Object.entries(r.cells).reverse())
    expect(serialize(shuffled)).toBe(serialize(t))
  })
  test("an empty table is valid", () => expect(parseTable(serialize({ fields: [], records: [], views: [] })).table.views).toHaveLength(1))
  test("a newer version opens read-only with a notice; unknown formats and bad bytes throw", () => {
    const newer = JSON.parse(serialize(filled()))
    newer.version = CURRENT_VERSION + 1
    const r = parseTable(newer)
    expect(r.readOnly).toBe(true)
    expect(r.notice).toContain("newer version")
    expect(() => parseTable("{nope")).toThrow(TableFormatError)
    expect(() => parseTable({ format: "zorel-board", version: 1 })).toThrow("not a zorel-table")
    expect(() => parseTable({ format: FORMAT, version: 0 })).toThrow("bad version")
  })
  test("an unknown field type opens read-only and is kept, never dropped", () => {
    const raw = JSON.parse(serialize(filled()))
    raw.fields.push({ id: "z", name: "Score", type: "rollup", extra: 1 })
    const r = parseTable(raw)
    expect(r.readOnly).toBe(true)
    expect(r.notice).toContain("Score (rollup)")
    expect(r.table.fields.at(-1)!.type).toBe("rollup")
  })
  test("MIGRATIONS runs older versions up (a fixture step)", () => {
    const saved = { ...MIGRATIONS }
    ;(MIGRATIONS as Record<number, (r: Record<string, unknown>) => Record<string, unknown>>)[0] = (r) => ({ ...r, version: 1 })
    try {
      expect(() => parseTable({ format: FORMAT, version: 1, fields: [], records: [] })).not.toThrow()
    } finally {
      for (const k of Object.keys(MIGRATIONS)) if (!(k in saved)) delete (MIGRATIONS as Record<string, unknown>)[k]
    }
  })
})
