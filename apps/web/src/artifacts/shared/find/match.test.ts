import { describe, expect, test } from "vitest"
import { findAll, MAX_MATCHES, replaceAll, stepIndex } from "./match"

const both = { matchCase: false }
const exact = { matchCase: true }

describe("findAll", () => {
  test("finds every occurrence left to right", () => {
    expect(findAll("a cat, a CAT, concatenate", "cat", both)).toEqual([{ from: 2, to: 5 }, { from: 9, to: 12 }, { from: 17, to: 20 }])
  })
  test("match case narrows it", () => {
    expect(findAll("a cat, a CAT", "CAT", exact)).toEqual([{ from: 9, to: 12 }])
  })
  test("an empty query finds nothing", () => {
    expect(findAll("abc", "", both)).toEqual([])
  })
  test("regex characters are literal", () => {
    expect(findAll("1+1=2 (a.b) [x]", "(a.b)", both)).toEqual([{ from: 6, to: 11 }])
    expect(findAll("a.b axb", ".", both)).toEqual([{ from: 1, to: 2 }])
    expect(findAll("$1 \\ ^", "\\", both)).toHaveLength(1)
  })
  test("matches do not overlap", () => {
    expect(findAll("aaaa", "aa", both)).toHaveLength(2)
  })
  test("a long text stops at the cap", () => {
    expect(findAll("e".repeat(MAX_MATCHES * 2), "e", both)).toHaveLength(MAX_MATCHES)
  })
  test("accents are different letters, case is folded for non-ASCII too", () => {
    expect(findAll("Ação", "ação", both)).toEqual([{ from: 0, to: 4 }])
    expect(findAll("acao", "ação", both)).toEqual([])
  })
})

describe("replaceAll", () => {
  test("replaces every occurrence, literally", () => {
    expect(replaceAll("a-b-c", "-", "$&", both)).toBe("a$&b$&c")
  })
  test("respects the case option", () => {
    expect(replaceAll("Foo foo", "foo", "x", exact)).toBe("Foo x")
    expect(replaceAll("Foo foo", "foo", "x", both)).toBe("x x")
  })
  test("an empty query changes nothing", () => {
    expect(replaceAll("abc", "", "x", both)).toBe("abc")
  })
})

describe("stepIndex", () => {
  test("wraps both ways and survives no matches", () => {
    expect(stepIndex(2, 3, 1)).toBe(0)
    expect(stepIndex(0, 3, -1)).toBe(2)
    expect(stepIndex(0, 0, 1)).toBe(0)
  })
})
