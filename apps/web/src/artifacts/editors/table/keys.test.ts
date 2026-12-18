import { describe, expect, test } from "vitest"
import { advance, isTyping, navigate } from "./keys"

const dims = { rows: 5, cols: 3 }

describe("navigate", () => {
  test("arrows move by one and stop at the edges", () => {
    expect(navigate({ r: 1, c: 1 }, "ArrowDown", dims)).toEqual({ r: 2, c: 1 })
    expect(navigate({ r: 0, c: 0 }, "ArrowUp", dims)).toEqual({ r: 0, c: 0 })
    expect(navigate({ r: 4, c: 2 }, "ArrowRight", dims)).toEqual({ r: 4, c: 2 })
  })
  test("Home and End go to the row's ends, with Ctrl to the table's corners", () => {
    expect(navigate({ r: 2, c: 1 }, "Home", dims)).toEqual({ r: 2, c: 0 })
    expect(navigate({ r: 2, c: 1 }, "End", dims)).toEqual({ r: 2, c: 2 })
    expect(navigate({ r: 2, c: 1 }, "End", dims, 10, true)).toEqual({ r: 4, c: 2 })
    expect(navigate({ r: 2, c: 1 }, "ArrowUp", dims, 10, true)).toEqual({ r: 0, c: 1 })
  })
  test("page keys move by a page, clamped", () => {
    expect(navigate({ r: 0, c: 0 }, "PageDown", dims, 3)).toEqual({ r: 3, c: 0 })
    expect(navigate({ r: 3, c: 0 }, "PageDown", dims, 3)).toEqual({ r: 4, c: 0 })
  })
  test("other keys, and an empty table, do not move", () => {
    expect(navigate({ r: 0, c: 0 }, "a", dims)).toBeNull()
    expect(navigate({ r: 0, c: 0 }, "ArrowDown", { rows: 0, cols: 3 })).toBeNull()
  })
})

describe("advance", () => {
  test("Enter goes down, Shift+Enter up", () => {
    expect(advance({ r: 1, c: 1 }, "Enter", false, dims)).toEqual({ r: 2, c: 1 })
    expect(advance({ r: 1, c: 1 }, "Enter", true, dims)).toEqual({ r: 0, c: 1 })
  })
  test("Tab goes right and wraps to the next row", () => {
    expect(advance({ r: 1, c: 1 }, "Tab", false, dims)).toEqual({ r: 1, c: 2 })
    expect(advance({ r: 1, c: 2 }, "Tab", false, dims)).toEqual({ r: 2, c: 0 })
    expect(advance({ r: 2, c: 0 }, "Tab", true, dims)).toEqual({ r: 1, c: 2 })
  })
  test("at the last cell it stays", () => {
    expect(advance({ r: 4, c: 2 }, "Tab", false, dims)).toEqual({ r: 4, c: 2 })
  })
})

test("typing is one printable key with no modifier", () => {
  const key = (k: string, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, ...mods })
  expect(isTyping(key("a"))).toBe(true)
  expect(isTyping(key("a", { metaKey: true }))).toBe(false)
  expect(isTyping(key("Enter"))).toBe(false)
})
