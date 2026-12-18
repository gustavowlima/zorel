import { starterTable } from "@zorel/table-core"
import { expect, test } from "vitest"
import * as edit from "./edits"
import { diffTables } from "./table-diff"

test("diffs fields, records and cells by id", () => {
  const a = edit.addRecord(starterTable(), "p", {}).table
  const [title, status] = [a.fields[0]!.id, a.fields[1]!.id]
  const b = structuredClone(a)
  b.records[0]!.cells[title] = "New title"
  b.fields[2]!.name = "Due"
  b.fields.push({ id: "z", name: "Notes", type: "text" })
  const c = edit.addRecord(b, "p").table
  const d = diffTables(a, c)
  expect(d.fieldsAdded).toEqual(["Notes"])
  expect(d.fieldsRenamed).toEqual([{ from: "Date", to: "Due" }])
  expect(d.recordsAdded).toBe(1)
  expect(d.changes).toEqual([{ record: "New title", field: "Title", before: null, after: "New title" }])
  expect(status).toBeTruthy()
})
