import { expect, test } from "bun:test"
import * as Y from "yjs"
import { applyOps, type Board, emptyBoard } from "./index"
import { between, docVersion, elementsOf, readBoard, restack, writeBoard } from "./yjs"
import { demo, ids, run } from "./test-helpers"

test("between: strictly inside the bounds, repeatedly, from either end", () => {
  let [lo, hi]: [string | null, string | null] = ["A", "B"]
  for (let i = 0; i < 40; i++) {
    const mid = between(lo, hi)
    expect(mid > lo! && mid < hi!).toBe(true)
    if (i % 2) lo = mid
    else hi = mid
  }
  const top = between("zz", null)
  expect(top > "zz").toBe(true)
  const bottom = between(null, "1")
  expect(bottom < "1").toBe(true)
  expect(between(null, null)).toBeString()
})

test("a board round-trips through a doc, z order included", () => {
  const doc = new Y.Doc()
  const board = demo()
  writeBoard(doc, emptyBoard(), board, "t")
  expect(readBoard(doc)).toEqual(board)
})

test("writing a change touches only what changed and new elements slot in by z", () => {
  const doc = new Y.Doc()
  const before = run(emptyBoard(), [{ op: "add", type: "note", text: "one" }, { op: "add", type: "note", text: "two" }], ids("a"))
  writeBoard(doc, emptyBoard(), before, "t")
  const moved: Board = { ...before, elements: [{ ...before.elements[0]!, text: "uno" }, before.elements[1]!] }
  const v = docVersion(doc)
  writeBoard(doc, before, moved, "t")
  expect(readBoard(doc).elements.map((e) => e.text)).toEqual(["uno", "two"])
  expect(docVersion(doc)).toBeGreaterThan(v)
  const extra = applyOps(moved, [{ op: "add", type: "note", text: "mid" }], ids("b"))
  if (!extra.ok) throw new Error("ops")
  const inMiddle: Board = { ...extra.board, elements: [moved.elements[0]!, extra.board.elements.at(-1)!, moved.elements[1]!] }
  writeBoard(doc, moved, inMiddle, "t")
  expect(readBoard(doc).elements.map((e) => e.text)).toEqual(["uno", "mid", "two"])
})

test("the version moves when something is deleted, and is the same after saving and loading", () => {
  const doc = new Y.Doc()
  const both = run(emptyBoard(), [{ op: "add", type: "note", text: "one" }, { op: "add", type: "note", text: "two" }], ids("a"))
  writeBoard(doc, emptyBoard(), both, "t")
  const v = docVersion(doc)
  writeBoard(doc, both, { ...both, elements: both.elements.slice(1) }, "t")
  expect(docVersion(doc)).toBeGreaterThan(v)
  const loaded = new Y.Doc()
  Y.applyUpdate(loaded, Y.encodeStateAsUpdate(doc))
  expect(docVersion(loaded)).toBe(docVersion(doc))
})

test("restack moves to the front and the back; two peers merge to one order", () => {
  const a = new Y.Doc()
  writeBoard(a, emptyBoard(), demo(), "t")
  const b = new Y.Doc()
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  const order = readBoard(a).elements.map((e) => e.id)
  restack(a, [order[0]!], "front", "t")
  restack(b, [order[1]!], "back", "t")
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
  const [ra, rb] = [readBoard(a).elements.map((e) => e.id), readBoard(b).elements.map((e) => e.id)]
  expect(ra).toEqual(rb)
  expect(ra.at(-1)).toBe(order[0]!)
  expect(ra[0]).toBe(order[1]!)
  expect(elementsOf(a).size).toBe(order.length)
})

test("an image element keeps its artifact id in the doc", () => {
  const doc = new Y.Doc()
  const board: Board = { background: "default", elements: [{ id: "p", type: "image", x: 0, y: 0, w: 240, h: 180, rotation: 0, frameId: null, style: { color: "default" }, text: "", artifactId: "art-9" }] }
  writeBoard(doc, emptyBoard(), board, "t")
  expect(readBoard(doc).elements[0]!.artifactId).toBe("art-9")
})

test("a manual route (`via`) is written to the doc, changed and removed like any field", () => {
  const doc = new Y.Doc()
  const el = { id: "a", type: "arrow" as const, x: 0, y: 0, w: 0, h: 0, rotation: 0, frameId: null, style: { color: "default" }, text: "", from: { x: 0, y: 0 }, to: { x: 100, y: 50 }, route: "elbow" as const }
  const plain: Board = { background: "default", elements: [el] }
  const routed: Board = { background: "default", elements: [{ ...el, via: [50, 0, 50, 50] }] }
  writeBoard(doc, emptyBoard(), plain, "t")
  writeBoard(doc, plain, routed, "t")
  expect(readBoard(doc)).toEqual(routed)
  writeBoard(doc, routed, plain, "t")
  expect(readBoard(doc)).toEqual(plain)
})
