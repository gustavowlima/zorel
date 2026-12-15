import { describe, expect, test } from "bun:test"
import { parseTable } from "@zorel/table-core"
import { readTable } from "@zorel/table-core/yjs"
import { Effect } from "effect"
import * as Y from "yjs"
import { kindAdapterContract } from "./kind-adapter.contract.ts"
import { tableAdapter } from "./table.ts"

kindAdapterContract(tableAdapter, {
  valid: [
    { op: "addRecord", cells: { Title: "Ship it", Status: "Done", Date: "2026-12-07" } },
    { op: "addField", name: "Qty", type: "number" }
  ],
  invalid: [{ op: "addRecord", cells: { Title: "x" } }, { op: "setCell", record: "nope", field: "Title", value: "y" }]
})

const who = { type: "agent", id: "a1" } as const
const open = () => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, tableAdapter.empty())
  return doc
}

describe("table adapter", () => {
  test("a new table starts with Title, Status (three options) and Date, and one view", () => {
    const t = readTable(open())
    expect(t.fields.map((f) => [f.name, f.type])).toEqual([["Title", "text"], ["Status", "select"], ["Date", "date"]])
    expect(t.fields[1]!.options).toHaveLength(3)
    expect(t.views).toHaveLength(1)
  })
  test("ops land in the doc stamped with the agent, and the saved version parses", () => {
    const doc = open()
    const done = Effect.runSync(tableAdapter.apply(doc, [{ op: "addRecord", cells: { Title: "a", Status: "In progress" } }], who))
    expect(done.summary).toContain("added 1 record")
    expect(readTable(doc).records[0]!.createdBy).toBe("agent:a1")
    const saved = parseTable(new TextDecoder().decode(tableAdapter.toSnapshot(doc).bytes))
    expect(saved.readOnly).toBe(false)
    expect(saved.table.records).toHaveLength(1)
  })
  test("a refused batch names every failure and carries the outline", () => {
    const doc = open()
    const e = Effect.runSync(Effect.flip(tableAdapter.apply(doc, [{ op: "setCell", record: "x", field: "Title", value: "1" }, { op: "removeField", field: "Nope" }], who)))
    expect(e.message).toContain("unknown_record")
    expect(e.message).toContain("unknown_field")
    expect(e.outline).toContain("fields:")
  })
  test("a saved version that is not a table is refused", () => {
    const e = Effect.runSync(Effect.flip(tableAdapter.fromSnapshot(open(), new TextEncoder().encode("{}"), who)))
    expect(e.message).toContain("could not be read")
  })
  test("the outline lists fields and ends with the version", () => {
    const text = tableAdapter.outline(open(), {})
    expect(text).toContain("0 records")
    expect(text).toMatch(/\nversion \d+$/)
  })
})
