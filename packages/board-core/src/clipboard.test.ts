import { expect, test } from "bun:test"
import { copyBoard, pasteBoard } from "./clipboard.ts"
import { type Board, type BoardElement } from "./types.ts"
import { ids } from "./test-helpers.ts"

const el = (id: string, o: Partial<BoardElement> = {}): BoardElement => ({ id, type: "note", x: 0, y: 0, w: 100, h: 100, rotation: 0, frameId: null, style: { color: "yellow" }, text: id, ...o })
const board: Board = {
  background: "default",
  elements: [
    el("f", { type: "frame", x: 0, y: 0, w: 400, h: 400 }),
    el("a", { x: 10, y: 10, frameId: "f" }),
    el("b", { x: 200, y: 10, frameId: "f" }),
    el("c", { x: 600, y: 600 }),
    el("ab", { type: "arrow", from: { shape: "a", side: "auto" }, to: { shape: "b", side: "auto" } }),
    el("ac", { type: "arrow", from: { shape: "a", side: "auto" }, to: { shape: "c", side: "auto" } }),
    el("free", { type: "arrow", from: { x: 0, y: 0 }, to: { x: 50, y: 50 } }),
    el("pic", { type: "image", artifactId: "art-1", x: 700, y: 0 })
  ]
}

const pasted = (text: string, at: Parameters<typeof pasteBoard>[3], into: Board = { background: "default", elements: [] }) => pasteBoard(into, text, ids("n"), at)!

test("nothing selected, nothing copied", () => expect(copyBoard(board, new Set())).toBeNull())

test("a frame brings what sits in it, and the arrow between two copied shapes", () => {
  const text = copyBoard(board, new Set(["f"]))!
  const out = pasted(text, { offset: 0 })
  expect(out.board.elements.map((e) => e.text)).toEqual(["f", "a", "b", "ab"])
})

test("an arrow glued to a shape that is not copied is left behind; a free arrow stays", () => {
  const out = pasted(copyBoard(board, new Set(["a", "ac", "free"]))!, { offset: 0 })
  expect(out.board.elements.map((e) => e.text)).toEqual(["a", "free"])
})

test("a paste gets new ids and links follow them", () => {
  const out = pasted(copyBoard(board, new Set(["a", "b", "ab"]))!, { offset: 0 })
  const [a, b, arrow] = out.board.elements
  expect(out.ids).toEqual(["n1", "n2", "n3"])
  expect(arrow!.from).toEqual({ shape: a!.id, side: "auto" })
  expect(arrow!.to).toEqual({ shape: b!.id, side: "auto" })
})

test("an element whose frame was not copied is free", () => {
  const out = pasted(copyBoard(board, new Set(["a"]))!, { offset: 0 })
  expect(out.board.elements[0]!.frameId).toBeNull()
})

test("offset moves everything by the step, free arrow ends too", () => {
  const out = pasted(copyBoard(board, new Set(["a", "free"]))!, { offset: 24 })
  expect(out.board.elements.map((e) => [e.x, e.y])).toEqual([[34, 34], [0, 0]])
  expect(out.board.elements[1]!.from).toEqual({ x: 24, y: 24 })
})

test("center puts the middle of the group on the point", () => {
  const out = pasted(copyBoard(board, new Set(["a", "b"]))!, { center: { x: 1000, y: 1000 } })
  const [a, b] = out.board.elements
  expect((a!.x + b!.x + b!.w) / 2).toBe(1000) // (x0 + x1) / 2 with x0 = a.x, x1 = b.x + b.w
  expect(a!.y + a!.h / 2).toBe(1000)
})

test("an image keeps its artifact, between boards, and lands on top of the target's stack", () => {
  const target: Board = { background: "blue", elements: [el("t")] }
  const out = pasted(copyBoard(board, new Set(["pic"]))!, { offset: 0 }, target)
  expect(out.board.background).toBe("blue")
  expect(out.board.elements.map((e) => e.id)).toEqual(["t", "n1"])
  expect(out.board.elements[1]!.artifactId).toBe("art-1")
})

test.each([["plain text"], [""], ['{"format":"other"}'], ['{"format":"zorel-board","version":1,"elements":[]}']])("not a board: %j", (text) =>
  expect(pasteBoard({ background: "default", elements: [] }, text, ids("n"), { offset: 0 })).toBeNull())

test("an oversized paste is refused", () => {
  const big: Board = { background: "default", elements: Array.from({ length: 1001 }, (_, i) => el(`e${i}`)) }
  expect(pasteBoard({ background: "default", elements: [] }, copyBoard(big, new Set(big.elements.map((e) => e.id)))!, ids("n"), { offset: 0 })).toBeNull()
})
