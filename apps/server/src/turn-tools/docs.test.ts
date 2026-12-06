import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import * as Y from "yjs"
import { KIND_ADAPTERS } from "../artifacts/kinds/index.ts"
import type { ToolPorts, TurnToolCtx } from "./context.ts"
import { type DocsPort, docs } from "./docs.ts"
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
  step: async () => ({}),
  finish: async () => ({}),
  onWrite: () => void log.push("write")
} as unknown as TurnToolCtx
const call = (name: string, args: Record<string, unknown>) => docs.handle(ctx, name, args)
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
})
