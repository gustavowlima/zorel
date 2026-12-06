import { applyOps, type Board, emptyBoard } from "@zorel/board-core"
import { expect, test } from "vitest"
import { boxOf, defaultBox, duplicate, moveElements, removeElements, reparent, setColor, strokeOf } from "./edit-ops"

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
