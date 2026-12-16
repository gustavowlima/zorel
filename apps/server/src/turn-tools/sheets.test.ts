import { beforeEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import * as Y from "yjs"
import { KIND_ADAPTERS } from "../artifacts/kinds/index.ts"
import { type SheetHost, sheets } from "./sheets.ts"
import { answer } from "./tool-effects.ts"
import type { ToolPorts, TurnToolCtx } from "./context.ts"
import { ToolRefusal } from "./tool-effects.ts"

const doc = new Y.Doc()
Y.applyUpdate(doc, KIND_ADAPTERS.sheet.empty())
const flags: string[] = []
const calls: string[] = []
const wired: { current: ToolPorts } = { current: {} } // the ports a test gives the turn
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
  const r = await Effect.runPromise(answer(sheets.handle(ctx, name, args)))
  return { text: ((r.content ?? [])[0] as { text: string }).text, error: r.isError === true }
}
const version = async () => Number(/version: (\d+)/.exec((await call("zorel_sheet_read", { artifact: "a1" })).text)![1])

beforeEach(() => {
  flags.length = 0
  calls.length = 0
  const host: SheetHost = { open: (_c, id) => (id === "a1" ? Effect.succeed({ doc, working: (t, a) => void flags.push(`${a}:${t}`) }) : Effect.fail(new ToolRefusal({ message: "No such artifact." }))) }
  wired.current = { sheets: host }
})

describe("zorel_sheet_*", () => {
  test("without a host the tools say sheets are not available", async () => {
    wired.current = {}
    expect((await call("zorel_sheet_read", { artifact: "a1" })).error).toBe(true)
  })
  test("a write names the version it read, shows presence first, and a read sees the result", async () => {
    const v = await version()
    const w = await call("zorel_sheet_write", { artifact: "a1", version: v, tab: "Sheet1", ops: [{ op: "set", range: "A1:A3", value: 2 }, { op: "set", range: "B1", value: "=SUM(A1:A3)" }] })
    expect(w.error).toBe(false)
    expect(flags[0]).toBe("writing:'Sheet1'!A1:A3")
    expect(calls).toEqual(["step:Edit sheet", "write", "finish:ok", `keep:{"artifact":"a1"}`])
    const r = await call("zorel_sheet_read", { artifact: "a1", range: "A1:B3", formulas: true })
    expect(r.text).toContain("1 | 2 | 6 {=SUM(A1:A3)}")
  })
  test("a format op sets styles from the tool's fields, and a colour outside the palette is refused", async () => {
    const ok = await call("zorel_sheet_write", { artifact: "a1", version: await version(), tab: "Sheet1", ops: [{ op: "format", range: "A1:B1", bold: true, textColor: "red", borders: "outer", align: "center" }] })
    expect(ok.error).toBe(false)
    expect((await call("zorel_sheet_read", { artifact: "a1", range: "A1:B1" })).text).toContain("{b;al=center;tc=red;bd=tbl}")
    const bad = await call("zorel_sheet_write", { artifact: "a1", version: await version(), ops: [{ op: "format", range: "A1", textColor: "chartreuse" }] })
    expect(bad.error).toBe(true)
    expect(bad.text).toContain("unknown_color")
  })
  test("a hex text and fill colour are accepted (short form canonicalised) and an invalid hex is refused", async () => {
    const ok = await call("zorel_sheet_write", { artifact: "a1", version: await version(), tab: "Sheet1", ops: [{ op: "format", range: "A1", textColor: "#FF0000", fillColor: "#0af" }] })
    expect(ok.error).toBe(false)
    expect((await call("zorel_sheet_read", { artifact: "a1", range: "A1" })).text).toContain("tc=#ff0000;fc=#00aaff")
    const bad = await call("zorel_sheet_write", { artifact: "a1", version: await version(), ops: [{ op: "format", range: "A1", fillColor: "#12345" }] })
    expect(bad.error).toBe(true)
    expect(bad.text).toContain("unknown_color")
  })
  test("a stale version writes nothing and returns the current area", async () => {
    const stale = (await version()) - 1
    const w = await call("zorel_sheet_write", { artifact: "a1", version: stale, ops: [{ op: "set", range: "A1", value: 99 }] })
    expect(w.error).toBe(true)
    expect(w.text).toContain("changed since you read it")
    expect(w.text).toContain("A1:A1")
    expect((await call("zorel_sheet_read", { artifact: "a1", range: "A1" })).text).not.toContain("99")
  })
  test("a bad batch is refused whole, with the reason", async () => {
    const before = await version()
    const w = await call("zorel_sheet_write", { artifact: "a1", version: before, ops: [{ op: "set", range: "A1", value: 7 }, { op: "delete_tab", tab: "Sheet1" }] })
    expect(w.error).toBe(true)
    expect(w.text).toContain("at least one tab")
    expect(await version()).toBe(before)
  })
  test("ops that do not match the schema are refused", async () => {
    const w = await call("zorel_sheet_write", { artifact: "a1", version: await version(), ops: [{ op: "explode" }] })
    expect(w.error).toBe(true)
  })
  test("no access is the host's answer", async () => {
    expect((await call("zorel_sheet_read", { artifact: "zz" })).text).toBe("No such artifact.")
  })
})
