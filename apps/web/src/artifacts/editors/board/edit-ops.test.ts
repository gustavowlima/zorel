import { applyOps, type Board, type BoardElement, emptyBoard } from "@zorel/board-core"
import { expect, test } from "vitest"
import { boxOf, defaultBox, duplicate, editElements, groupElements, moveElements, removeElements, reparent, setColor, strokeOf, ungroupElements, unlockAll } from "./edit-ops"

let n = 0
const board = (): Board => {
  const r = applyOps(emptyBoard(), [
    { op: "add", type: "frame", text: "F" },
    { op: "add", type: "note", text: "in", at: { place: "inside", target: "f1" } },
    { op: "add", type: "note", text: "out", at: { place: "below", target: "f1" } },
    { op: "connect", from: "n1", to: "n2" }
  ], () => `x${++n}`)
  if (!r.ok) throw new Error(r.error.message)
  return r.board
}
const byText = (b: Board, t: string) => b.elements.find((e) => e.text === t)!

test("moving a frame takes its children, moving a child alone does not move the frame", () => {
  const b = board()
  const frame = b.elements.find((e) => e.type === "frame")!
  const moved = moveElements(b, new Set([frame.id]), 100, 50)
  expect(byText(moved, "in").x).toBe(byText(b, "in").x + 100)
  expect(byText(moved, "out").x).toBe(byText(b, "out").x)
  const child = moveElements(b, new Set([byText(b, "in").id]), 10, 0)
  expect(child.elements.find((e) => e.type === "frame")!.x).toBe(frame.x)
})

test("dropping a shape into a frame adopts it, out of it frees it", () => {
  const b = board()
  const f = b.elements.find((e) => e.type === "frame")!
  const out = byText(b, "out")
  const into = moveElements(b, new Set([out.id]), f.x + 40 - out.x, f.y + 60 - out.y)
  expect(byText(reparent(into, new Set([out.id])), "out").frameId).toBe(f.id)
  const away = moveElements(b, new Set([byText(b, "in").id]), 2000, 0)
  expect(byText(reparent(away, new Set([byText(b, "in").id])), "in").frameId).toBeNull()
})

test("removing a shape removes its arrows; removing a frame frees what was in it", () => {
  const b = board()
  expect(removeElements(b, new Set([byText(b, "in").id])).elements.some((e) => e.type === "arrow")).toBe(false)
  const freed = removeElements(b, new Set([b.elements.find((e) => e.type === "frame")!.id]))
  expect(byText(freed, "in").frameId).toBeNull()
})

test("duplicating copies shapes and the arrows between them, offset, with fresh ids", () => {
  const b = board()
  const both = new Set([byText(b, "in").id, byText(b, "out").id])
  const d = duplicate(b, both, () => `c${++n}`)
  expect(d.ids).toHaveLength(3)
  expect(d.board.elements).toHaveLength(b.elements.length + 3)
  const arrow = d.board.elements.find((e) => e.type === "arrow" && d.ids.includes(e.id))!
  expect(arrow.from && "shape" in arrow.from && d.ids.includes(arrow.from.shape)).toBe(true)
  const lone = duplicate(b, new Set([byText(b, "in").id]), () => `d${++n}`)
  expect(lone.ids).toHaveLength(1) // the arrow would point at the original: not copied
})

test("only known colour tokens apply", () => {
  const b = board()
  const id = byText(b, "in").id
  expect(byText(setColor(b, new Set([id]), "pink"), "in").style.color).toBe("pink")
  expect(setColor(b, new Set([id]), "#ff0000")).toBe(b)
})

test("box, default size and strokes", () => {
  const b = board()
  expect(boxOf(b, new Set())).toBeNull()
  expect(boxOf(b, new Set(b.elements.map((e) => e.id)))!.w).toBeGreaterThan(100)
  expect(defaultBox("note", { x: 100, y: 100 })).toEqual({ x: 20, y: 40, w: 160, h: 120 })
  const s = strokeOf([{ x: 10, y: 10 }, { x: 11, y: 10 }, { x: 50, y: 40 }], "s", 5)!
  expect(s.points).toEqual([0, 0, 40, 30])
  expect(strokeOf([{ x: 1, y: 1 }], "t", 5)).toBeNull()
})

const els = (...e: Array<Partial<BoardElement> & { id: string; type: BoardElement["type"] }>): Board => ({ background: "default", elements: e.map((x) => ({ x: 0, y: 0, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "default" }, text: "", ...x })) })
const ids = (...a: string[]) => new Set(a)

test("restyles only the selected elements, skipping fields a type does not honour and locked elements", () => {
  const b = els({ id: "n", type: "note" }, { id: "r", type: "rect" }, { id: "l", type: "rect", locked: "all" }, { id: "x", type: "rect" })
  const out = editElements(b, ids("n", "r", "l"), { color: "blue", strokeWidth: "bold" })
  expect(out.elements.map((e) => e.style)).toEqual([{ color: "blue" }, { color: "blue", strokeWidth: "bold" }, { color: "default" }, { color: "default" }])
})
test("converts a shape and omits the default kind", () => {
  const b = els({ id: "e", type: "ellipse" })
  const hex = editElements(b, ids("e"), {}, { shape: "hexagon" }).elements[0]!
  expect([hex.type, hex.shape]).toEqual(["rect", "hexagon"])
  const back = editElements({ ...b, elements: [hex] }, ids("e"), {}, { shape: "rect" }).elements[0]!
  expect(back.shape).toBeUndefined()
})
test("sets connector props only on arrows and a note size on notes", () => {
  const b = els({ id: "a", type: "arrow" }, { id: "n", type: "note" }, { id: "r", type: "rect" })
  const out = editElements(b, ids("a", "n", "r"), {}, { route: "curved", endHead: "dot", noteSize: "wide" }).elements
  expect([out[0]!.route, out[0]!.endHead, out[1]!.w, out[1]!.noteSize, out[2]!.route]).toEqual(["curved", "dot", 240, "wide", undefined])
})
test("locks, and a locked element can be unlocked but not restyled", () => {
  const b = els({ id: "r", type: "rect" })
  const locked = editElements(b, ids("r"), {}, { locked: "all" })
  expect(editElements(locked, ids("r"), { color: "red" }).elements[0]!.style.color).toBe("default")
  expect(unlockAll(locked).elements[0]!.locked).toBeUndefined()
  expect(editElements(locked, ids("r"), {}, { locked: undefined }).elements[0]!.locked).toBeUndefined()
})
test("groups two or more shapes, never arrows, and ungroups the whole group", () => {
  const b = els({ id: "a", type: "rect" }, { id: "b", type: "rect" }, { id: "c", type: "rect" }, { id: "ar", type: "arrow" })
  expect(groupElements(b, ids("a"), () => "g")).toBe(b)
  const g = groupElements(b, ids("a", "b", "ar"), () => "g1")
  expect(g.elements.map((e) => e.groupId)).toEqual(["g1", "g1", undefined, undefined])
  expect(ungroupElements(g, ids("a")).elements.every((e) => e.groupId === undefined)).toBe(true)
})

test("a manual route goes along when both its shapes move or are duplicated; with one it stays", () => {
  const b = els({ id: "a", type: "rect", groupId: "g" }, { id: "b", type: "rect", x: 300, groupId: "g" }, { id: "l", type: "arrow", route: "elbow", via: [160, 30], from: { shape: "a", side: "right" }, to: { shape: "b", side: "left" } })
  expect(moveElements(b, ids("a", "b"), 10, 5).elements[2]!.via).toEqual([170, 35])
  expect(moveElements(b, ids("a"), 10, 5).elements[2]!.via).toEqual([160, 30])
  let k = 0
  const d = duplicate(b, ids("a", "b"), () => `d${++k}`).board.elements
  expect(d[5]!.via).toEqual([184, 54])
  expect(d[3]!.groupId).toBe(d[4]!.groupId)
  expect(d[3]!.groupId).not.toBe("g")
})
