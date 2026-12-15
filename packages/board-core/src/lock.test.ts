import { expect, test } from "bun:test"
import { type Board, type BoardElement, isLocked } from "./index.ts"

const el = (id: string, extra: Partial<BoardElement> = {}): BoardElement => ({ id, type: "note", x: 0, y: 0, w: 10, h: 10, rotation: 0, frameId: null, style: { color: "default" }, text: "", ...extra })
const board = (...elements: BoardElement[]): Board => ({ background: "default", elements })

test.each([
  ["free element", el("a"), false, undefined],
  ["locked itself", el("a", { locked: "all" }), true, undefined],
  ["child of a frame locked all", el("a", { frameId: "f" }), true, "all"],
  ["child of a frame locked background", el("a", { frameId: "f" }), false, "background"],
  ["child of an unlocked frame", el("a", { frameId: "f" }), false, undefined]
] as const)("isLocked: %s", (_name, a, want, frameLock) => {
  const f = el("f", { type: "frame", ...(frameLock ? { locked: frameLock } : {}) })
  expect(isLocked(a, board(f, a))).toBe(want)
})

test("a frame locked background is itself locked", () => {
  const f = el("f", { type: "frame", locked: "background" })
  expect(isLocked(f, board(f))).toBe(true)
})
