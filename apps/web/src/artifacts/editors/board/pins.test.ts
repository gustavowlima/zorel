import type { BoardElement } from "@zorel/board-core"
import type { Thread } from "@zorel/client"
import { expect, test } from "vitest"
import { anchorFor, goneThreads, keepOrphans, PIN_R, pinAt, type PinThread, pinsOf, pinThreads, tipOf } from "./pins"

const el = (id: string, type: BoardElement["type"], x: number, y: number, w: number, h: number, text = ""): BoardElement => ({ id, type, x, y, w, h, text, style: {} } as BoardElement)
const shapes = new Map([["a", el("a", "rect", 100, 100, 200, 80, "Plan")], ["f", el("f", "frame", 0, 400, 500, 300, "Launch")]])
const pin = (id: string, anchor: Partial<PinThread["anchor"]>, replies = 0): PinThread => ({ id, anchor: { kind: "board", v: 1, ...anchor }, replies, resolved: false })

test("an element pin touches the top right corner and sits outside it", () => {
  expect(tipOf({ kind: "board", v: 1, element: "a" }, shapes, 1)).toEqual({ x: 300, y: 100 })
  const [p] = pinsOf([pin("t", { element: "a" })], shapes, 1)
  expect(p!.at).toEqual({ x: 300 + PIN_R, y: 100 - PIN_R })
})

test("the pin keeps its size on screen: its offset in world units shrinks with the zoom", () => {
  const [p] = pinsOf([pin("t", { element: "a" })], shapes, 2)
  expect(p!.at).toEqual({ x: 300 + PIN_R / 2, y: 100 - PIN_R / 2 })
})

test("a pin follows a moved element and a pin on empty canvas uses its point", () => {
  const moved = new Map(shapes).set("a", el("a", "rect", 500, 0, 200, 80))
  expect(tipOf({ kind: "board", v: 1, element: "a" }, moved, 1)).toEqual({ x: 700, y: 0 })
  expect(tipOf({ kind: "board", v: 1, point: { x: 12, y: 34 } }, shapes, 1)).toEqual({ x: 12, y: 34 })
})

test("a frame pin sits at the end of its title tab, above the frame", () => {
  const tip = tipOf({ kind: "board", v: 1, frame: "f" }, shapes, 1)!
  expect(tip.x).toBeGreaterThan(0)
  expect(tip.x).toBeLessThan(500)
  expect(tip.y).toBe(394)
})

test("pins on the same target stand side by side; the pin of a gone target is skipped", () => {
  const pins = pinsOf([pin("1", { element: "a" }), pin("2", { element: "a" }), pin("3", { element: "gone" })], shapes, 1)
  expect(pins.map((p) => p.id)).toEqual(["1", "2"])
  expect(pins[1]!.at.x - pins[0]!.at.x).toBeGreaterThan(2 * PIN_R)
})

test("pins outside the view are culled and the active one is drawn last", () => {
  const near = pin("near", { point: { x: 10, y: 10 } }), far = pin("far", { point: { x: 5000, y: 5000 } }), second = pin("second", { point: { x: 40, y: 40 } })
  const view = { x: 0, y: 0, w: 800, h: 600 }
  expect(pinsOf([near, far], shapes, 1, view).map((p) => p.id)).toEqual(["near"])
  expect(pinsOf([near, second], shapes, 1, view, "near").map((p) => p.id)).toEqual(["second", "near"])
})

test("a hit is the topmost bubble under the point, with a little slop and a constant size on screen", () => {
  const pins = pinsOf([pin("1", { point: { x: 100, y: 100 } })], shapes, 1)
  const c = pins[0]!.at
  expect(pinAt(pins, c, 1)?.id).toBe("1")
  expect(pinAt(pins, { x: c.x + PIN_R + 2, y: c.y }, 1)?.id).toBe("1")
  expect(pinAt(pins, { x: c.x + PIN_R + 10, y: c.y }, 1)).toBeNull()
  const far = pinsOf([pin("1", { point: { x: 100, y: 100 } })], shapes, 0.5)
  expect(pinAt(far, { x: far[0]!.at.x + 2 * PIN_R, y: far[0]!.at.y }, 0.5)?.id).toBe("1") // 12 px on screen is 24 world units at 50 %
  expect(pinAt(far, { x: far[0]!.at.x + 2 * PIN_R + 20, y: far[0]!.at.y }, 0.5)).toBeNull()
})

test("gone threads: an element or frame that left the board, never a point", () => {
  const t = (id: string, anchor: object) => ({ id, anchor: { kind: "board", v: 1, ...anchor } }) as Pick<Thread, "id" | "anchor">
  const list = [t("1", { element: "a" }), t("2", { element: "gone" }), t("3", { frame: "gone" }), t("4", { point: { x: 1, y: 1 } })]
  expect([...goneThreads(list, shapes)]).toEqual(["2", "3"])
  expect([...goneThreads([t("7", { frame: "a" })], shapes)]).toEqual(["7"]) // an id that is not a frame is not that frame
  expect(goneThreads(list, new Map([["a", shapes.get("a")!], ["gone", shapes.get("a")!]])).has("2")).toBe(false) // it came back (an undo): no longer gone
})

test("pinThreads keeps open threads, resolved ones only when shown or active, and counts replies", () => {
  const t = (id: string, status: "open" | "resolved", count: number) => ({ id, status, count, orphaned: false, anchor: { kind: "board", v: 1, point: { x: 1, y: 1 } } }) as unknown as Thread
  const list = [t("o", "open", 3), t("r", "resolved", 1)]
  expect(pinThreads(list, false, null).map((p) => [p.id, p.replies])).toEqual([["o", 2]])
  expect(pinThreads(list, true, null).map((p) => p.id)).toEqual(["o", "r"])
  expect(pinThreads(list, false, "r").map((p) => p.id)).toEqual(["o", "r"])
})

test("the anchor of a click: the element or frame hit with its text as the quote, else the rounded point", () => {
  expect(anchorFor(shapes.get("a")!, { x: 0, y: 0 })).toEqual({ kind: "board", v: 1, element: "a", point: { x: 0, y: 0 }, quote: "Plan" })
  expect(anchorFor(shapes.get("f")!, { x: 0, y: 0 })).toEqual({ kind: "board", v: 1, frame: "f", point: { x: 0, y: 0 }, quote: "Launch" })
  expect(anchorFor(null, { x: 10.6, y: -3.2 })).toEqual({ kind: "board", v: 1, point: { x: 11, y: -3 } })
})

test("a pin of a gone target stays: at the last place it was seen, else at the anchor's point, else nowhere; it is flagged orphan", () => {
  const seen = new Map<string, { x: number; y: number }>()
  const live = pin("1", { element: "a" })
  const gone = pin("1", { element: "gone" })
  expect(keepOrphans([live], shapes, 1, seen)).toEqual([live]) // nothing gone: same list
  const last = tipOf(live.anchor, shapes, 1)!
  const kept = keepOrphans([gone], new Map(), 1, seen) // the same thread, its element deleted
  expect(kept[0]!.orphan).toBe(true)
  expect(pinsOf(kept, new Map(), 1)[0]).toMatchObject({ id: "1", orphan: true, at: { x: last.x + PIN_R, y: last.y - PIN_R } })
  const hinted = keepOrphans([pin("2", { element: "gone", point: { x: 7, y: 9 } })], new Map(), 1, new Map())
  expect(tipOf(hinted[0]!.anchor, new Map(), 1)).toEqual({ x: 7, y: 9 })
  expect(pinsOf(keepOrphans([pin("3", { element: "gone" })], new Map(), 1, new Map()), new Map(), 1)).toEqual([]) // no place known: the panel still lists it
})
