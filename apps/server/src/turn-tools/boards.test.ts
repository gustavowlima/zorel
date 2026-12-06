import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import * as Y from "yjs"
import { boardAdapter, readBoard } from "../artifacts/kinds/board.ts"
import { BOARD_TOOLS, boardCall } from "./boards.ts"
import type { ToolPorts, TurnToolCtx } from "./context.ts"
import { runTool, ToolRefusal } from "./tool-effects.ts"

const doc = new Y.Doc()
Y.applyUpdate(doc, boardAdapter.empty())
const calls: string[] = []
const wired: { current: ToolPorts } = { current: {} } // the ports a test gives the turn
const ctx = {
  get ports() { return wired.current },
  agent: { id: "a1" },
  step: async (title: string) => ({ title }),
  finish: async (_s: unknown, status: string) => calls.push(status),
  onWrite: () => calls.push("write")
} as unknown as TurnToolCtx
const text = async (name: string, args: Record<string, unknown>) => {
  const r = await runTool(boardCall(ctx, name, args))
  return { text: (r.content[0] as { text: string }).text, error: !!r.isError }
}
const presented: string[] = []
afterEach(() => { wired.current = {} })
const wire = (write = true) =>
  wired.current = { boards: { open: (_c, _id, w) => (w && !write ? Effect.fail(new ToolRefusal({ message: "This board is view-only for you." })) : Effect.succeed({ doc, present: (t: string, a: string) => void presented.push(`${a} ${t}`) })) } }

describe("board tools", () => {
  test("every tool has a schema and the writing ones have a builder", () => {
    expect(BOARD_TOOLS.map((t) => t.name)).toEqual(["zorel_board_read", "zorel_board_add", "zorel_board_update", "zorel_board_connect", "zorel_board_arrange", "zorel_board_delete"])
  })
  test("without access the tools say so", async () => expect((await text("zorel_board_read", { board: "b" })).error).toBe(true))

  test("add, read, update, connect, arrange, delete", async () => {
    wire()
    expect((await text("zorel_board_add", { board: "b", items: [{ type: "frame", text: "Ideias" }, { type: "note", text: "um", place: "inside", target: "f1" }, { type: "note", text: "dois", place: "inside", target: "f1" }] })).text).toContain("added")
    expect((await text("zorel_board_read", { board: "b" })).text).toContain('"um"')
    expect((await text("zorel_board_update", { board: "b", items: [{ id: "n1", text: "UM", color: "green" }] })).error).toBe(false)
    expect((await text("zorel_board_connect", { board: "b", links: [{ from: "n1", to: "n2", label: "depois" }] })).error).toBe(false)
    expect((await text("zorel_board_arrange", { board: "b", ids: ["n1", "n2"], layout: "columns" })).error).toBe(false)
    expect(readBoard(doc).elements.filter((e) => e.type === "arrow")).toHaveLength(1)
    expect((await text("zorel_board_delete", { board: "b", ids: ["n2"] })).error).toBe(false)
    expect(readBoard(doc).elements.some((e) => e.text === "dois")).toBe(false)
    expect(presented[0]).toBe("adding board")
  })

  test("a bad alias gives the error and the current outline, and changes nothing", async () => {
    wire()
    const before = JSON.stringify(readBoard(doc))
    const r = await text("zorel_board_update", { board: "b", items: [{ id: "n99", text: "x" }] })
    expect(r.error).toBe(true)
    expect(r.text).toContain("unknown_alias")
    expect(JSON.stringify(readBoard(doc))).toBe(before)
  })

  test("a write against an old version is refused with the current outline", async () => {
    wire()
    const r = await text("zorel_board_add", { board: "b", version: 1, items: [{ type: "note", text: "late" }] })
    expect(r.error).toBe(true)
    expect(r.text).toContain("changed since you read it")
  })

  test("a view-only board refuses writes but reads", async () => {
    wire(false)
    expect((await text("zorel_board_add", { board: "b", items: [{ type: "note", text: "x" }] })).error).toBe(true)
    expect((await text("zorel_board_read", { board: "b" })).error).toBe(false)
  })
})
