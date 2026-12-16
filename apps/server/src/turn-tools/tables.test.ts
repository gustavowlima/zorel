import { beforeEach, describe, expect, test } from "bun:test"
import { readTable } from "@zorel/table-core/yjs"
import { Effect } from "effect"
import * as Y from "yjs"
import { KIND_ADAPTERS } from "../artifacts/kinds/index.ts"
import { type TableHost, tables } from "./tables.ts"
import { answer } from "./tool-effects.ts"
import type { ToolPorts, TurnToolCtx } from "./context.ts"
import { ToolRefusal } from "./tool-effects.ts"

const doc = new Y.Doc()
Y.applyUpdate(doc, KIND_ADAPTERS.table.empty())
const flags: string[] = []
const calls: string[] = []
const wired: { current: ToolPorts } = { current: {} }
const ctx = {
  get ports() { return wired.current },
  agent: { id: "ag1" },
  row: { id: "run1" },
  step: (title: string) => Effect.sync(() => (calls.push(`step:${title}`), { id: "s" })),
  finish: (s: unknown, status: string) => Effect.sync(() => (calls.push(`finish:${status}`), s)),
  keep: (s: { args: string }) => void calls.push(`keep:${s.args}`),
  onWrite: () => void calls.push("write")
} as unknown as TurnToolCtx
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await Effect.runPromise(answer(tables.handle(ctx, name, args)))
  return { text: ((r.content ?? [])[0] as { text: string }).text, error: r.isError === true }
}
const read = (extra: Record<string, unknown> = {}) => call("zorel_table_read", { artifact: "a1", ...extra })
const version = async () => Number(/version: (\d+)/.exec((await read()).text)![1])

beforeEach(() => {
  flags.length = 0
  calls.length = 0
  const host: TableHost = { open: (_c, id) => (id === "a1" ? Effect.succeed({ doc, working: (t, a) => void flags.push(`${a}:${t}`) }) : Effect.fail(new ToolRefusal({ message: "No such artifact." }))) }
  wired.current = { tables: host }
})

describe("zorel_table_*", () => {
  test("without a host the tools say tables are not available", async () => {
    wired.current = {}
    expect((await read()).error).toBe(true)
    expect((await call("zorel_table_add", { artifact: "a1", records: [{ cells: {} }] })).text).toContain("not available")
  })
  test("add by field name and option label; the read shows labels and the new ids", async () => {
    const w = await call("zorel_table_add", { artifact: "a1", records: [{ cells: { Title: "Write spec", Status: "done", Date: "2026-12-07" } }, { cells: { Title: "Build", Status: "In progress" } }] })
    expect(w.error).toBe(false)
    expect(w.text).toContain("added 2 records")
    expect(calls).toEqual(["step:Add table records", "write", "finish:ok", `keep:{"artifact":"a1"}`])
    const r = await read()
    expect(r.text).toContain("| Write spec | Done | 2026-12-07")
    expect(r.text).toContain("| Build | In progress |")
  })
  test("read filters and sorts by names and labels, and pages", async () => {
    const r = await read({ filter: [{ field: "status", op: "is", value: "Done" }], sort: [{ field: "Title", dir: "asc" }] })
    expect(r.text).toContain("1 match")
    expect(r.text).toContain("Write spec")
    expect(r.text).not.toContain("Build |")
    expect((await read({ filter: [{ field: "Status", op: "is", value: "Blocked" }] })).error).toBe(true)
    expect((await read({ view: "nope" })).text).toContain('no view "nope"')
  })
  test("edit changes only the cells given, and null empties", async () => {
    const id = readTable(doc).records[1]!.id
    expect((await call("zorel_table_edit", { artifact: "a1", edits: [{ record: id, cells: { Status: "Done", Date: "2026-01-01" } }] })).error).toBe(false)
    const date = readTable(doc).fields.find((f) => f.name === "Date")!.id
    expect(readTable(doc).records[1]!.cells[date]).toBe("2026-01-01")
    await call("zorel_table_edit", { artifact: "a1", edits: [{ record: id, cells: { Date: null } }] })
    expect(readTable(doc).records[1]!.cells[date]).toBeUndefined()
    expect(Object.keys(readTable(doc).records[1]!.cells)).toHaveLength(2) // Title and Status stay
  })
  test("a bad batch is refused whole with {index, code} and the doc is untouched", async () => {
    const before = await version()
    const id = readTable(doc).records[0]!.id
    const w = await call("zorel_table_edit", { artifact: "a1", edits: [{ record: id, cells: { Title: "changed" } }, { record: "nope", cells: { Title: "x" } }] })
    expect(w.error).toBe(true)
    expect(w.text).toContain("unknown_record")
    expect(w.text).toContain("(operation 2)")
    expect(await version()).toBe(before)
    expect(calls.at(-1)).toBe("finish:error")
  })
  test("a stale version writes nothing and returns the current state; no version is fine", async () => {
    const stale = (await version()) - 1
    const w = await call("zorel_table_add", { artifact: "a1", version: stale, records: [{ cells: { Title: "late" } }] })
    expect(w.error).toBe(true)
    expect(w.text).toContain("changed since you read it")
    expect(readTable(doc).records.some((r) => Object.values(r.cells).includes("late"))).toBe(false)
  })
  test("schema: add a field, retype with a loss needs force, options, view", async () => {
    expect((await call("zorel_table_schema", { artifact: "a1", ops: [{ op: "addField", name: "Qty", type: "number" }, { op: "addOption", field: "Status", label: "Blocked", color: "red" }] })).error).toBe(false)
    const refused = await call("zorel_table_schema", { artifact: "a1", ops: [{ op: "retypeField", field: "Title", type: "number" }] })
    expect(refused.error).toBe(true)
    expect(refused.text).toContain("cells_not_converted")
    expect(refused.text).toContain("force")
    const forced = await call("zorel_table_schema", { artifact: "a1", ops: [{ op: "retypeField", field: "Title", type: "number", force: true }] })
    expect(forced.text).toContain("emptied")
    await call("zorel_table_schema", { artifact: "a1", ops: [{ op: "retypeField", field: "Title", type: "text" }, { op: "setView", filter: [{ field: "Status", op: "isNot", value: "Blocked" }], sort: [{ field: "Date", dir: "desc" }] }] })
    expect(readTable(doc).views[0]!.filter).toHaveLength(1)
  })
  test("schema refuses record ops and bad ops; ops outside the contract are refused", async () => {
    expect((await call("zorel_table_schema", { artifact: "a1", ops: [{ op: "addRecord", cells: {} }] })).text).toContain("zorel_table_add")
    expect((await call("zorel_table_schema", { artifact: "a1", ops: [{ op: "addField", name: "X", type: "person" }] })).error).toBe(true)
    expect((await call("zorel_table_schema", { artifact: "a1", ops: [{ op: "addOption", field: "Status", label: "Z", color: "chartreuse" }] })).error).toBe(true)
  })
  test("remove deletes by id; more than 100 changes are refused before anything runs", async () => {
    const id = readTable(doc).records[0]!.id
    expect((await call("zorel_table_remove", { artifact: "a1", records: [id] })).text).toContain("removed 1 record")
    const many = await call("zorel_table_add", { artifact: "a1", records: Array.from({ length: 101 }, () => ({ cells: {} })) })
    expect(many.error).toBe(true)
    expect(many.text).toContain("too_many_ops")
    expect((await call("zorel_table_add", { artifact: "a1", records: [{ cells: "x" }] })).error).toBe(true)
  })
  test("an unknown artifact is the host's refusal", async () => {
    expect((await call("zorel_table_read", { artifact: "zzz" })).text).toBe("No such artifact.")
  })
})
