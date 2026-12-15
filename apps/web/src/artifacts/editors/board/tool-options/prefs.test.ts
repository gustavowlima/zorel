import { expect, test } from "vitest"
import type { BoardElement } from "@zorel/board-core"
import type { Store } from "../../../../platform/local-store"
import { DEFAULT_PREFS, loadPrefs, patchPrefs, PREFS_KEY, savePrefs, styledElement } from "./prefs"

const memory = (): Store => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) } }
const el = (type: BoardElement["type"]): BoardElement => ({ id: "x", type, x: 0, y: 0, w: 100, h: 60, rotation: 0, frameId: null, style: { color: "default" }, text: "" })

test("prefs persist per tool and ignore junk", () => {
  const s = memory()
  savePrefs(patchPrefs(DEFAULT_PREFS, "shape", { color: "red", shape: "hexagon" }), s)
  expect(loadPrefs(s).shape).toMatchObject({ color: "red", shape: "hexagon" })
  expect(loadPrefs(s).note).toEqual(DEFAULT_PREFS.note)
  s.setItem(PREFS_KEY, '{"shape":5,"bogus":{"a":1}}')
  expect(loadPrefs(s)).toEqual(DEFAULT_PREFS)
})

test("the text tool carries font, weight, size and colour to the new text", () => {
  const prefs = patchPrefs(DEFAULT_PREFS, "text", { font: "mono", weight: "bold", fontPx: 32, color: "red" })
  expect(styledElement(el("text"), prefs).style).toEqual({ color: "red", font: "mono", weight: "bold", fontPx: 32, fontSize: "m" })
})

test("patching with undefined clears a choice", () => {
  expect(patchPrefs(DEFAULT_PREFS, "shape", { color: undefined }).shape).toEqual({ shape: "rect" })
})

test("a new element takes the tool's colour; the shape kind only from the shape tool", () => {
  const prefs = patchPrefs(DEFAULT_PREFS, "shape", { color: "teal", shape: "hexagon" })
  const plain = styledElement(el("rect"), prefs)
  expect([plain.style.color, plain.shape]).toEqual(["teal", undefined])
  const shaped = styledElement(el("rect"), prefs, true)
  expect(shaped.shape).toBe("hexagon")
  const arrow = styledElement(el("arrow"), prefs)
  expect([arrow.route, arrow.endHead]).toEqual(["elbow", "arrow"])
  expect(styledElement(el("frame"), prefs).style.color).toBe("default")
})

test("showAuthor is a note preference: persisted, and only a note made while it is on gets the author", () => {
  const s = memory()
  expect(DEFAULT_PREFS.note.showAuthor).toBe(true)
  expect(styledElement(el("note"), DEFAULT_PREFS, false, "Ana").author).toBe("Ana")
  expect(styledElement(el("note"), DEFAULT_PREFS).author).toBeUndefined()
  const off = patchPrefs(DEFAULT_PREFS, "note", { showAuthor: false })
  savePrefs(off, s)
  expect(loadPrefs(s).note.showAuthor).toBe(false)
  expect(styledElement(el("note"), loadPrefs(s), false, "Ana").author).toBeUndefined()
  expect(styledElement(el("text"), DEFAULT_PREFS, false, "Ana").author).toBeUndefined()
})
