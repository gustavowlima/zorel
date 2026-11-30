import { describe, expect, it } from "vitest"
import { splitBlocks } from "./blocks"

describe("splitBlocks", () => {
  it("cuts at blank lines and keeps every character", () => {
    const text = "Hello **world**.\n\nSecond paragraph\n\nThird"
    const { closed, open } = splitBlocks(text)
    expect(closed).toEqual(["Hello **world**.\n\n", "Second paragraph\n\n"])
    expect(open).toBe("Third")
    expect(closed.join("") + open).toBe(text)
  })
  it("a growing text keeps its closed blocks: only the open one changes", () => {
    const a = splitBlocks("One\n\nTw")
    const b = splitBlocks("One\n\nTwo three")
    expect(a.closed).toEqual(b.closed)
    expect(b.open).toBe("Two three")
  })
  it("an unclosed code fence stays one open block, blank lines and all", () => {
    const { closed, open } = splitBlocks("Intro\n\n```ts\nconst a = 1\n\nconst b = 2")
    expect(closed).toEqual(["Intro\n\n"])
    expect(open).toBe("```ts\nconst a = 1\n\nconst b = 2")
    expect(splitBlocks("```ts\na\n\nb\n```\n\nAfter").closed).toEqual(["```ts\na\n\nb\n```\n\n"])
  })
  it("a loose list is one block", () => {
    const text = "- one\n\n- two\n\n- three"
    expect(splitBlocks(text).closed).toEqual([])
    expect(splitBlocks("- one\n- two\n\nAfter it").closed).toEqual(["- one\n- two\n\n"])
  })
})
