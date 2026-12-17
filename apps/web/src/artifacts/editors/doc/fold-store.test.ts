import { beforeEach, describe, expect, test } from "vitest"
import { foldedIds, isFolded, setFolded } from "./fold-store"

describe("folded sections", () => {
  beforeEach(() => localStorage.clear())
  test("closing and opening is remembered per artifact and block", () => {
    expect(isFolded("a1", "b1")).toBe(false)
    setFolded("a1", "b1", true)
    expect(isFolded("a1", "b1")).toBe(true)
    expect(isFolded("a2", "b1")).toBe(false)
    setFolded("a1", "b1", false)
    expect([...foldedIds("a1")]).toEqual([])
  })
  test("unreadable storage reads as nothing folded", () => {
    localStorage.setItem("zorel.doc.folded.a1", "{not json")
    expect(isFolded("a1", "b1")).toBe(false)
  })
})
