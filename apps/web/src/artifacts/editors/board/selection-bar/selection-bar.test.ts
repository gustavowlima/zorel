import type { BoardElement } from "@zorel/board-core"
import { expect, test } from "vitest"
import { controlsFor } from "./controls-for"
import { placeBar } from "./position"

const el = (type: BoardElement["type"], extra: Partial<BoardElement> = {}): BoardElement => ({ id: type, type, x: 0, y: 0, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "default" }, text: "", ...extra })

test("controls per element family", () => {
  expect(controlsFor([el("note")])).toEqual([["color", "noteSize"], ["font", "textColor", "textWeight", "textSize", "align", "author"], ["lock"]])
  expect(controlsFor([el("rect")])[0]).toEqual(["shape", "color", "line"])
  expect(controlsFor([el("ellipse")])[0]).toEqual(["shape", "color", "line"])
  expect(controlsFor([el("frame")])).toEqual([["color", "fill"], ["font", "textColor", "textWeight", "textSize"], ["lockMode"]])
  expect(controlsFor([el("text")])).toEqual([["font", "textColor", "textWeight", "textSize", "align"]])
  expect(controlsFor([el("arrow")])).toEqual([["route", "startHead", "endHead"], ["color", "line", "fill"], ["font", "textColor", "textWeight", "textSize"]])
  expect(controlsFor([el("freehand")])).toEqual([["color", "weight"]])
  expect(controlsFor([el("image")])).toEqual([["lock"]])
  expect(controlsFor([])).toEqual([])
})

test("several elements: only what all share, then align and group", () => {
  const out = controlsFor([el("note", { id: "a" }), el("rect", { id: "b" })])
  expect(out.flat()).toEqual(["color", "font", "textColor", "textWeight", "textSize", "align", "lock", "arrange", "group"])
  expect(controlsFor([el("arrow", { id: "a" }), el("note", { id: "b" })]).flat()).toEqual(["color", "font", "textColor", "textWeight", "textSize", "arrange", "group"])
  expect(controlsFor([el("note", { id: "a" }), el("note", { id: "b" })]).flat()).toContain("noteSize")
})

test("a locked selection can only be unlocked", () => {
  expect(controlsFor([el("rect", { locked: "all" })])).toEqual([["lock"]])
  expect(controlsFor([el("frame", { locked: "background" })])).toEqual([["lockMode"]])
  expect(controlsFor([el("rect", { id: "a", locked: "all" }), el("rect", { id: "b" })])[0]).toContain("shape")
})

const stage = { w: 1000, h: 700 }
const bar = { w: 300, h: 44 }

test("the bar sits centred 34px above the selection", () => {
  expect(placeBar({ x: 400, y: 300, w: 100, h: 60 }, bar, stage)).toEqual({ x: 300, y: 222, side: "above", visible: true })
})
test("it flips below when there is no room above", () => {
  const p = placeBar({ x: 400, y: 20, w: 100, h: 60 }, bar, stage)
  expect([p.side, p.y]).toEqual(["below", 114])
})
test("it is clamped inside the stage on both axes", () => {
  expect(placeBar({ x: -50, y: 300, w: 100, h: 60 }, bar, stage).x).toBe(8)
  expect(placeBar({ x: 980, y: 300, w: 100, h: 60 }, bar, stage).x).toBe(1000 - 8 - 300)
  const tall = placeBar({ x: 400, y: 10, w: 100, h: 690 }, bar, stage)
  expect(tall.y).toBeGreaterThanOrEqual(8)
  expect(tall.y + bar.h).toBeLessThanOrEqual(700 - 8)
})
test("it hides when the selection is off the stage", () => {
  expect(placeBar({ x: 2000, y: 300, w: 100, h: 60 }, bar, stage).visible).toBe(false)
})

test("an embed offers open source, copy link and unlink, then lock; mixed with a note it offers only what both share", () => {
  expect(controlsFor([el("embed")])).toEqual([["openSource", "copyEmbedLink", "refreshEmbed", "unlink"], ["lock"]])
  expect(controlsFor([el("embed", { locked: "all" })])).toEqual([["lock"]])
  expect(controlsFor([el("embed", { id: "a" }), el("note", { id: "b" })]).flat()).toEqual(["lock", "arrange", "group"])
})
