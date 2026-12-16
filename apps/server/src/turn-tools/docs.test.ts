import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import * as Y from "yjs"
import { KIND_ADAPTERS } from "../artifacts/kinds/index.ts"
import type { ToolPorts, TurnToolCtx } from "./context.ts"
import { type DocsPort, docs } from "./docs.ts"
import { answer } from "./tool-effects.ts"
import { ToolRefusal } from "./tool-effects.ts"

const who = { type: "agent", id: "a1" } as const
const doc = new Y.Doc()
Y.applyUpdate(doc, KIND_ADAPTERS.document.empty())
Effect.runSync(KIND_ADAPTERS.document.apply(doc, [{ op: "append", markdown: "# Plan\n\nOld text.\n\n# Risks\n\nNone." }], who))

const log: string[] = []
const port = (version: number, deny = false): DocsPort => ({
  open: (_ctx, _id, mode) => (deny && mode === "write" ? Effect.fail(new ToolRefusal({ message: "You can only read this document." })) : Effect.succeed({ doc, version })),
  presence: (_ctx, _id, working) => Effect.sync(() => void log.push(working ? `presence ${working.target}` : "presence off")),
  author: () => who
})
const wired: { current: ToolPorts } = { current: {} } // the ports a test gives the turn
const ctx = {
  get ports() { return wired.current },
  agent: undefined,
  step: () => Effect.sync(() => ({})),
  finish: () => Effect.sync(() => ({})),
  keep: () => {},
  onWrite: () => void log.push("write")
} as unknown as TurnToolCtx
const call = (name: string, args: Record<string, unknown>) => Effect.runPromise(answer(docs.handle(ctx, name, args)))
const text = (r: Awaited<ReturnType<typeof call>>) => (r.content[0] as { text: string }).text

afterEach(() => { wired.current = {}; log.length = 0 })

describe("document tools", () => {
  test("not available until a port is wired", async () => {
    expect((await call("zorel_doc_read", { artifact: "x" })).isError).toBe(true)
  })
  test("read gives the version and the outline, or one section", async () => {
    wired.current = { docs: port(3) }
    expect(text(await call("zorel_doc_read", { artifact: "x" }))).toContain("Version 3")
    expect(text(await call("zorel_doc_read", { artifact: "x", section: "s2" }))).toContain("None.")
    expect((await call("zorel_doc_read", { artifact: "x", section: "s9" })).isError).toBe(true)
  })
  test("an edit with an old version is refused with the current outline", async () => {
    wired.current = { docs: port(3) }
    const r = await call("zorel_doc_edit", { artifact: "x", version: 2, ops: [{ op: "append", markdown: "z" }] })
    expect(r.isError).toBe(true)
    expect(text(r)).toContain("s1 # Plan")
    expect(log).toEqual([])
  })
  test("markdown with a hex text colour or highlight becomes marks (canonical hex); another colour value stays literal text", async () => {
    wired.current = { docs: port(3) }
    const r = await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "append", markdown: '<span style="color:#F80;background-color:#ffe680">warm</span> <span style="color:red">named</span>' }] })
    expect(r.isError).toBe(false)
    const snapshot = new TextDecoder().decode(KIND_ADAPTERS.document.toSnapshot(doc).bytes)
    expect(snapshot).toContain('<span style="color:#ff8800;background-color:#ffe680">warm</span>')
    expect(snapshot).toContain("color:red") // not a mark: kept as the source text it was
  })
  test("an edit shows presence first, applies, and clears presence", async () => {
    wired.current = { docs: port(3) }
    const r = await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "replace_text", find: "Old text.", replace: "New text.", section: "s1" }] })
    expect(r.isError).toBe(false)
    expect(log).toEqual(["write", "presence s1", "presence off"])
    expect(new TextDecoder().decode(KIND_ADAPTERS.document.toSnapshot(doc).bytes)).toContain("New text.")
  })
  test("a read-only agent and malformed ops are refused", async () => {
    wired.current = { docs: port(3, true) }
    expect(text(await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "append", markdown: "z" }] }))).toContain("only read")
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "nope" }] })).isError).toBe(true)
  })
  test("pages: add one, read the list and the page's outline, edit it, refuse an unknown page", async () => {
    wired.current = { docs: port(3) }
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "add_page", title: "Notes", markdown: "# Side\n\ntext" }] })).isError).toBe(false)
    const listing = text(await call("zorel_doc_read", { artifact: "x" }))
    expect(listing).toContain("Pages:")
    const id = /^ {2}(\w+) "Notes"/m.exec(listing)![1]!
    expect(text(await call("zorel_doc_read", { artifact: "x", page: id }))).toContain("s1 # Side")
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "append", markdown: "more", page: id }] })).isError).toBe(false)
    expect(text(await call("zorel_doc_read", { artifact: "x", page: id, section: "s1" }))).toContain("more")
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "append", markdown: "z", page: "nope" }] })).isError).toBe(true)
  })
  test("embed: resolved as the person; denied or missing is an error, ok lands as a block and shows in the outline", async () => {
    const state = { current: "denied" as "denied" | "ok" }
    const refs = { resolve: (_c: TurnToolCtx, rs: ReadonlyArray<{ artifact: string }>) => Effect.succeed(rs.map((ref) => ({ ref, state: state.current, ...(state.current === "ok" ? { title: "Budget", kind: "sheet" } : {}) }))) }
    wired.current = { docs: port(3), refs: refs as never }
    const op = { op: "embed", ref: { artifact: "other", mode: "card" }, after: "s1" }
    const denied = await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [op] })
    expect(denied.isError).toBe(true)
    expect(text(denied)).toContain("may not open")
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ ...op, ref: { artifact: "x", mode: "card" } }] })).isError).toBe(true)
    state.current = "ok"
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [op] })).isError).toBe(false)
    const noMode = { op: "embed", ref: { artifact: "other" }, after: "s1" } // no mode: it follows its source
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [noMode] })).isError).toBe(false)
    expect(text(await call("zorel_doc_read", { artifact: "x" }))).toContain("embed -> Budget (sheet) [ok]")
    wired.current = { docs: port(3) }
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [op] })).isError).toBe(true)
  })
  test("a data table block: inserted for a table the person may open, listed with its id and title, removed by id", async () => {
    const refs = { resolve: (_c: TurnToolCtx, rs: ReadonlyArray<{ artifact: string }>) => Effect.succeed(rs.map((ref) => ({ ref, state: "ok", title: "Clients", kind: "table" }))) }
    wired.current = { docs: port(3), refs: refs as never }
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "data_table", table: "t9", after: "s1" }] })).isError).toBe(false)
    expect(text(await call("zorel_doc_read", { artifact: "x" }))).toContain("data table -> Clients (table) [ok] id t9")
    expect(new TextDecoder().decode(KIND_ADAPTERS.document.toSnapshot(doc).bytes)).toContain('\\"as\\":\\"table\\"')
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "remove_data_table", table: "t9" }] })).isError).toBe(false)
    expect(text(await call("zorel_doc_read", { artifact: "x" }))).not.toContain("data table ->")
    expect((await call("zorel_doc_edit", { artifact: "x", version: 3, ops: [{ op: "remove_data_table", table: "t9" }] })).isError).toBe(true) // none left
  })
})
