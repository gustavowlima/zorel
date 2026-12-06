import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import * as Y from "yjs"
import { boardAdapter, between, docVersion, readBoard } from "./board.ts"
import { KIND_ADAPTERS } from "./index.ts"
import { kindAdapterContract } from "./kind-adapter.contract.ts"

kindAdapterContract(boardAdapter, {
  valid: [
    { op: "add", type: "frame", text: "Ideias" },
    { op: "add", type: "note", text: "Login social", at: { place: "inside", target: "f1" } },
    { op: "add", type: "note", text: "Exportar PDF", at: { place: "inside", target: "f1" } },
    { op: "connect", from: "n1", to: "n2", label: "depois" }
  ],
  invalid: [{ op: "update", id: "n99", text: "x" }]
})

const who = { type: "agent", id: "a1" } as const
const open = () => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, boardAdapter.empty())
  return doc
}
const run = (doc: Y.Doc, ...ops: Parameters<typeof boardAdapter.apply>[1]) => Effect.runSync(boardAdapter.apply(doc, ops, who))

describe("board adapter", () => {
  test("is the registered adapter for boards", () => expect(KIND_ADAPTERS.board).toBe(boardAdapter))

  test("ops land in the Yjs doc in z order and read back", () => {
    const doc = open()
    run(doc, { op: "add", type: "note", text: "um" }, { op: "add", type: "note", text: "dois", at: { place: "near", target: "n1" } })
    expect(readBoard(doc).elements.map((e) => e.text)).toEqual(["um", "dois"])
    run(doc, { op: "update", id: "n1", text: "UM", color: "pink" })
    const [a] = readBoard(doc).elements
    expect(a).toMatchObject({ text: "UM", style: { color: "pink" } })
  })

  test("a delete removes the element and the arrows that held it", () => {
    const doc = open()
    run(doc, { op: "add", type: "note", text: "a" }, { op: "add", type: "note", text: "b" }, { op: "connect", from: "n1", to: "n2" })
    run(doc, { op: "delete", ids: ["n1"] })
    expect(readBoard(doc).elements.map((e) => e.text)).toEqual(["b"])
  })

  test("an agent write carries its own origin, so a person's undo does not take it back", () => {
    const doc = open()
    const origins: unknown[] = []
    doc.on("afterTransaction", (t: Y.Transaction) => origins.push(t.origin))
    run(doc, { op: "add", type: "text", text: "x" })
    expect(origins).toEqual(["agent:a1"])
  })

  test("two peers adding at once keep both and agree on the order", () => {
    const a = open()
    const b = new Y.Doc()
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    run(a, { op: "add", type: "note", text: "from a" })
    run(b, { op: "add", type: "note", text: "from b" })
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    expect(readBoard(a).elements.map((e) => e.id).sort()).toEqual(readBoard(b).elements.map((e) => e.id).sort())
    expect(readBoard(a).elements.map((e) => e.text)).toEqual(readBoard(b).elements.map((e) => e.text))
  })

  test("the version grows with every write and the outline names it", () => {
    const doc = open()
    const v0 = docVersion(doc)
    run(doc, { op: "add", type: "note", text: "x" })
    expect(docVersion(doc)).toBeGreaterThan(v0)
    expect(boardAdapter.outline(doc, {})).toContain(`version ${docVersion(doc)}`)
  })

  test("the preview is an SVG", () => {
    const doc = open()
    run(doc, { op: "add", type: "note", text: "x" })
    expect(Effect.runSync(boardAdapter.preview!(doc)).svg).toContain("<svg")
  })
})

describe("between", () => {
  test("is strictly between its bounds, also when inserting at the ends and in a gap again and again", () => {
    let lo: string | null = null
    let hi: string | null = null
    for (let i = 0; i < 200; i++) {
      const z = between(lo, hi)
      if (lo !== null) expect(z > lo).toBe(true)
      if (hi !== null) expect(z < hi).toBe(true)
      if (i % 2) lo = z
      else hi = lo === null ? null : z
      if (i === 0) lo = z
    }
    let last: string | null = null
    for (let i = 0; i < 500; i++) { const z = between(last, null); if (last) expect(z > last).toBe(true); last = z }
    expect(last!.length).toBeLessThan(40)
  })
})
