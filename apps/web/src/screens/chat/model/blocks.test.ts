import { describe, expect, it } from "vitest"
import { definitions, endsInFence, fenceAfter, splitBlocks } from "./blocks"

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
  it("a fence closes only with the same character, at least as long, and nothing after it (CommonMark)", () => {
    const text = "````md\n```ts\nconst a = 1\n\n```\n````\n\nAfter"
    expect(splitBlocks(text).closed).toEqual(["````md\n```ts\nconst a = 1\n\n```\n````\n\n"])
    // "```js" has an info string: it never closes; "~~~" doesn't close a backtick fence.
    expect(splitBlocks("```\na\n```js\n\n~~~\n\nb").closed).toEqual([])
    // Every streaming prefix keeps the invariant and never closes the outer fence early.
    for (let n = 0; n <= text.length; n++) {
      const { closed, open } = splitBlocks(text.slice(0, n))
      expect(closed.join("") + open).toBe(text.slice(0, n))
      if (n < text.indexOf("````\n\n", 5) + 5) expect(closed).toEqual([])
    }
  })
})

describe("fenceAfter", () => {
  const cases: Array<[string | undefined, string, string | undefined]> = [
    [undefined, "```ts title", "```"],
    [undefined, "   ~~~", "~~~"],
    [undefined, "    ```", undefined], // 4 spaces: indented code, not a fence
    [undefined, "``` a`b", undefined], // a backtick in a backtick fence's info string
    [undefined, "~~~ a`b", "~~~"],
    ["```", "```  ", undefined],
    ["```", "````", undefined],
    ["````", "```", "````"],
    ["```", "```ts", "```"],
    ["```", "~~~", "```"]
  ]
  it.each(cases)("open %s, line %j → %s", (open, line, after) => expect(fenceAfter(open, line)).toBe(after))
})

describe("definitions", () => {
  it("collects link reference and footnote definitions, never from code", () => {
    expect(definitions(["See [x][1].\n\n", "[1]: https://a.example\n[^n]: A note.\n\n", "```\n[2]: https://b.example\n```"])).toBe("[1]: https://a.example\n[^n]: A note.")
    expect(definitions(["plain"])).toBe("")
  })
  it("knows a block that ends inside a fence", () => {
    expect(endsInFence("```ts\nconst a")).toBe(true)
    expect(endsInFence("```ts\nconst a\n```")).toBe(false)
  })
})
