import { applyOps, emptyBoard } from "@zorel/board-core"
import { expect, test } from "vitest"
import * as Y from "yjs"
import { between, LOCAL, readBoard, restack, undoManagerOf, writeBoard } from "./scene-sync"

let n = 0
const id = () => `e${++n}`
const grow = (doc: Y.Doc, ops: Parameters<typeof applyOps>[1]) => {
  const before = readBoard(doc)
  const r = applyOps(before, ops, id)
  if (!r.ok) throw new Error(r.error.message)
  writeBoard(doc, before, r.board)
}

test("a board written to Yjs reads back the same, in order", () => {
  const doc = new Y.Doc()
  grow(doc, [{ op: "add", type: "note", text: "a" }, { op: "add", type: "note", text: "b" }, { op: "connect", from: "n1", to: "n2" }])
  expect(readBoard(doc).elements.map((e) => e.type)).toEqual(["note", "note", "arrow"])
  expect(readBoard(doc).elements[0]!.text).toBe("a")
})

test("two peers editing the same board converge", () => {
  const a = new Y.Doc()
  const b = new Y.Doc()
  grow(a, [{ op: "add", type: "note", text: "base" }])
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  grow(a, [{ op: "update", id: "n1", text: "from a" }])
  grow(b, [{ op: "add", type: "note", text: "from b" }])
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  expect(readBoard(a)).toEqual(readBoard(b))
  expect(readBoard(a).elements).toHaveLength(2)
})

test("undo takes back only this client's writes, not a remote or agent write", () => {
  const doc = new Y.Doc()
  const undo = undoManagerOf(doc)
  grow(doc, [{ op: "add", type: "note", text: "mine" }])
  const before = readBoard(doc)
  const r = applyOps(before, [{ op: "add", type: "note", text: "agent's" }], id)
  if (!r.ok) throw new Error("ops")
  writeBoard(doc, before, r.board, "agent:a1")
  undo.undo()
  expect(readBoard(doc).elements.map((e) => e.text)).toEqual(["agent's"])
  expect(LOCAL).toBe("local")
})

test("restack puts elements in front of or behind the rest", () => {
  const doc = new Y.Doc()
  grow(doc, [{ op: "add", type: "note", text: "a" }, { op: "add", type: "note", text: "b" }, { op: "add", type: "note", text: "c" }])
  const first = readBoard(doc).elements[0]!.id
  restack(doc, [first], "front")
  expect(readBoard(doc).elements.map((e) => e.text)).toEqual(["b", "c", "a"])
  restack(doc, [first], "back")
  expect(readBoard(doc).elements.map((e) => e.text)).toEqual(["a", "b", "c"])
})

test("between stays strictly inside its bounds", () => {
  let z: string | null = null
  for (let i = 0; i < 300; i++) { const next = between(z, null); if (z) expect(next > z).toBe(true); z = next }
  const lo = "V"
  const hi = "W"
  const mid = between(lo, hi)
  expect(mid > lo && mid < hi).toBe(true)
  expect(emptyBoard().elements).toHaveLength(0)
})
