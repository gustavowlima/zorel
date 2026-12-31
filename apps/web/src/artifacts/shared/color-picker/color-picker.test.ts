import { expect, test } from "vitest"
import type { Store } from "../../../platform/local-store"
import { mix, parseTyped, tintOf } from "./hex"
import { moveFocus } from "./navigate"
import { byRecent, loadRecents, MAX_RECENT, pushRecent, recentsKey, saveRecent } from "./recents"

const memory = (): Store => {
  const m = new Map<string, string>()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
}

test("typed colours are validated by board-core rules", () => {
  expect(parseTyped("ABC")).toBe("#aabbcc")
  expect(parseTyped("#FF8800")).toBe("#ff8800")
  for (const bad of ["", "#12", "#12345", "#gggggg", "red", "#ff880080", "rgb(1,2,3)"]) expect(parseTyped(bad)).toBeNull()
})

test("tints move towards white", () => {
  expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080")
  expect(tintOf("#000000", 1)).toBe("#ffffff")
  expect(tintOf("#ff0000")).toBe("#ff9999")
})

test("recents: most recent first, deduped, capped, invalid ignored", () => {
  expect(pushRecent(["#111111", "#222222"], "#222222")).toEqual(["#222222", "#111111"])
  expect(pushRecent(["#111111"], "#nope")).toEqual(["#111111"])
  let list: string[] = []
  for (let i = 0; i < 30; i++) list = pushRecent(list, `#0000${i.toString(16).padStart(2, "0")}`)
  expect(list).toHaveLength(MAX_RECENT)
  expect(list[0]).toBe("#00001d")
})

test("recents are kept per kind in the local store and survive junk", () => {
  const s = memory()
  saveRecent("board", "#abcdef", s)
  saveRecent("board", "#123456", s)
  saveRecent("doc", "#ffffff", s)
  expect(loadRecents("board", s)).toEqual(["#123456", "#abcdef"])
  expect(loadRecents("doc", s)).toEqual(["#ffffff"])
  s.setItem(recentsKey("sheet"), '["#aaa","x",3,"#bbbbbb"]')
  expect(loadRecents("sheet", s)).toEqual(["#aaaaaa", "x", "#bbbbbb"]) // a palette id is a word
  s.setItem(recentsKey("sheet"), "{broken")
  expect(loadRecents("sheet", s)).toEqual([])
})

test("a document's colours come the last used first, the rest as they were", () => {
  expect(byRecent(["red", "#111111", "blue", "#222222"], ["blue", "#999999", "#111111"])).toEqual(["blue", "#111111", "red", "#222222"])
})

test("arrow keys move inside a row and between rows", () => {
  const sizes = [14, 14, 3]
  expect(moveFocus(sizes, { row: 0, col: 13 }, "ArrowRight")).toEqual({ row: 0, col: 0 })
  expect(moveFocus(sizes, { row: 0, col: 0 }, "ArrowLeft")).toEqual({ row: 0, col: 13 })
  expect(moveFocus(sizes, { row: 1, col: 9 }, "ArrowDown")).toEqual({ row: 2, col: 2 })
  expect(moveFocus(sizes, { row: 0, col: 4 }, "ArrowUp")).toBeNull()
  expect(moveFocus(sizes, { row: 1, col: 4 }, "End")).toEqual({ row: 1, col: 13 })
  expect(moveFocus(sizes, { row: 1, col: 4 }, "x")).toBeNull()
})
