import { expect, test } from "bun:test"
import { boardTexts, serialize } from "./json.ts"
import type { BoardElement } from "./types.ts"

const el = (id: string, text: string): BoardElement => ({ id, type: "note", x: 0, y: 0, w: 10, h: 10, rotation: 0, frameId: null, style: { color: "default" }, text })

test("board texts skip elements without words and give the rest trimmed, in order", () => {
  expect(boardTexts(serialize({ background: "default", elements: [el("a", " hi "), el("b", ""), el("c", "x")] }))).toEqual(["hi", "x"])
  expect(boardTexts("bad")).toEqual([])
})
