// A sticky note's empty-text hint and author line, seen through a recording canvas context.
import { type BoardElement, SpatialIndex } from "@zorel/board-core"
import { expect, test } from "vitest"
import { drawScene } from "./draw"
import { AUTHOR_STRIP, textBox } from "./draw-text"
import { resolvePalette } from "./palette"
import { createRouter } from "./routes"

interface Text { text: string; x: number; y: number; alpha: number }
const draw = (el: BoardElement): Text[] => {
  const st: Record<string, unknown> = { globalAlpha: 1, measureText: (t: string) => ({ width: t.length * 7 }) }
  const out: Text[] = []
  const ctx = new Proxy(st, {
    get: (t, k: string) => (k === "fillText" ? (text: string, x: number, y: number) => out.push({ text, x, y, alpha: t.globalAlpha as number }) : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true }
  }) as unknown as CanvasRenderingContext2D
  const board = { background: "default" as const, elements: [el] }
  const index = new SpatialIndex(board)
  drawScene(ctx, board, index.query({ x: -1000, y: -1000, w: 4000, h: 4000 }), { zoom: 1, panX: 0, panY: 0 }, { w: 2000, h: 1600 }, 1, resolvePalette(document.documentElement), undefined, createRouter())
  return out
}
const note = (extra: Partial<BoardElement> = {}): BoardElement => ({ id: "n", type: "note", x: 0, y: 0, w: 160, h: 120, rotation: 0, frameId: null, style: { color: "yellow" }, text: "", ...extra })

test("an empty note shows the muted hint at the top-left; a note with text does not", () => {
  const [hint] = draw(note())
  expect(hint).toMatchObject({ text: "Add text", x: 14, y: 14, alpha: 0.45 })
  expect(draw(note({ text: "hi" })).map((t) => t.text)).toEqual(["hi"])
  expect(draw({ ...note(), type: "rect" })).toEqual([])
})

test("the author is drawn small at the bottom-left, and the text box leaves a strip for it", () => {
  const drawn = draw(note({ text: "hi", author: "Ana" }))
  expect(drawn.find((t) => t.text === "Ana")).toMatchObject({ x: 14, alpha: 0.6 })
  expect(textBox(note({ author: "Ana" })).h).toBe(textBox(note()).h - AUTHOR_STRIP)
  expect(draw(note({ text: "hi" })).some((t) => t.text === "Ana")).toBe(false)
})
