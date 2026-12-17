// The Rust round trip tests of crates/zorel-markdown (tests/roundtrip.rs), on the TypeScript port: reading a page and
// writing it back keeps what it says, and the canonical text is a fixed point.
import { describe, expect, test } from "bun:test"
import { type Block, type Document, noMarks, parse, run, write } from "./markdown"

const CORPUS = [
  "Hello world\n\nSecond paragraph\n",
  "# H1\n\n## H2\n\n### H3\n\n###### H6\n",
  "**bold** and *italic* and ~~strike~~ and `code`\n",
  '[Zorel](https://zorel.dev "Title") and <https://x.io>\n',
  "- a\n- b\n- c\n",
  "1. one\n2. two\n3. three\n",
  "3. x\n4. y\n",
  "- a\n  - b\n  - c\n- d\n",
  "- a\n\n- b\n",
  "- [ ] todo\n- [x] done\n",
  "> quote line\n> more\n\nafter\n",
  "> - a\n> - b\n",
  "```rust\nfn main() {}\n```\n",
  "- item\n\n  ```js\n  let x = 1;\n  ```\n",
  "before\n\n---\n\nafter\n",
  "| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n",
  "See ![logo](logo.png) here\n",
  "A <b>bold</b> word\n",
  "line one  \nline two\n",
  "\\*not emphasis\\* and \\# not heading and 1\\. not list\n",
  "a_b_c and 2 * 3 * 4 and <tag> & entity &amp;\n",
  "\\- not a list\n",
  "# C\\#\n",
  "Text[^1]\n\n[^1]: note\n",
  "1. first\n   - sub\n   - sub2\n2. second\n",
  "> ```\n> code\n> ```\n",
  "````\n```\nx\n```\n````\n",
  "Title\n===\n",
  "* a\n* b\n",
  "***bold italic*** and `` a`b ``\n",
  "[`code link`](https://a.b/c)\n",
  "- a\n  > quoted\n",
  "para\n\n    indented code\n"
]

describe("round trip", () => {
  test.each(CORPUS)("keeps its document and its text: %j", (source) => {
    const first = parse(source)
    const text = write(first)
    const again = parse(text)
    expect(again, `the document changed through ${JSON.stringify(text)}`).toEqual(first)
    expect(write(again), "the text is not a fixed point").toBe(text)
  })

  test("the canonical form of common markdown", () => {
    const cases: Array<[string, string]> = [
      ["- a\n- b\n", "- a\n- b\n"],
      ["* a\n* b\n", "- a\n- b\n"],
      ["1. one\n2. two\n", "1. one\n2. two\n"],
      ["3. x\n4. y\n", "3. x\n4. y\n"],
      ["**bold** *it*\n", "**bold** *it*\n"],
      ["__bold__ _it_\n", "**bold** *it*\n"],
      ["~~x~~\n", "~~x~~\n"],
      ["Title\n===\n", "# Title\n"],
      ["##  H2 \n", "## H2\n"],
      ["```rust\nfn main() {}\n```\n", "```rust\nfn main() {}\n```\n"],
      ["    indented\n", "```\nindented\n```\n"],
      ["before\n\n***\n\nafter\n", "before\n\n---\n\nafter\n"],
      ["- a\n  ***\n", "- a\n  ***\n"],
      ["[t](<a b>)\n", "[t](<a b>)\n"],
      ["", ""]
    ]
    for (const [source, canonical] of cases) expect(write(parse(source)), `canonical text of ${JSON.stringify(source)}`).toBe(canonical)
  })

  test("a loose list stays loose and a tight one stays tight", () => {
    const loose = parse("- a\n\n- b\n")
    const tight = parse("- a\n- b\n")
    expect(loose.blocks[0]).toMatchObject({ kind: "list", loose: true })
    expect(tight.blocks[0]).toMatchObject({ kind: "list", loose: false })
    expect(write(loose)).toBe("- a\n\n- b\n")
    expect(write(tight)).toBe("- a\n- b\n")
  })

  test("a nested tight list is written without blank lines", () => {
    const doc = parse("- a\n  - b\n  - c\n- d\n")
    expect(write(doc)).toBe("- a\n  - b\n  - c\n- d\n")
    expect(doc.blocks[0]).toMatchObject({ kind: "list", loose: false })
    expect(doc.blocks[0]).toHaveProperty("items.length", 2)
  })

  test("an unmodelled block keeps its source", () => {
    const doc = parse("<div>\nhi\n</div>\n\nafter\n")
    expect(doc.blocks[0]).toMatchObject({ kind: "raw" })
    expect(write(doc)).toBe("<div>\nhi\n</div>\n\nafter\n")
  })

  test("a table is read into cells and written as it was", () => {
    const source = "| a | b |\n| - | - |\n| 1 | 2 |\n\nafter\n"
    const doc = parse(source)
    expect(doc.blocks[0]).toMatchObject({ kind: "table" })
    expect((doc.blocks[0] as Extract<Block, { kind: "table" }>).rows).toHaveLength(1)
    expect(write(doc)).toBe(source)
  })

  test("an image is kept as written, with its alt text for the reader", () => {
    const source = 'A ![the *logo*](logo.png "Title") and ![](empty.png) end\n'
    const doc = parse(source)
    const paragraph = doc.blocks[0] as Extract<Block, { kind: "paragraph" }>
    expect(paragraph.runs.filter((each) => each.verbatim).map((each) => [each.text, each.alt])).toEqual([
      ['![the *logo*](logo.png "Title")', "the logo"],
      ["![](empty.png)", ""]
    ])
    expect(write(doc)).toBe(source)
  })

  test("a link with a code span keeps the link", () => {
    const doc = parse("[`code link`](https://a.b/c)\n")
    const paragraph = doc.blocks[0] as Extract<Block, { kind: "paragraph" }>
    expect(paragraph.runs).toHaveLength(1)
    expect(paragraph.runs[0]?.marks.code).toBe(true)
    expect(paragraph.runs[0]?.marks.link).not.toBeNull()
    expect(write(doc)).toBe("[`code link`](https://a.b/c)\n")
  })

  test("a task item keeps its checkbox", () => {
    const doc = parse("- [ ] todo\n- [x] done\n")
    const list = doc.blocks[0] as Extract<Block, { kind: "list" }>
    expect(list.items.map((item) => item.task)).toEqual([false, true])
  })

  test("a table inside a list item keeps its place", () => {
    const doc = parse("1. item\n\n   | a | b |\n   | - | - |\n   | 1 | 2 |\n\n2. next\n")
    const text = write(doc)
    expect(parse(text)).toEqual(doc)
    expect(write(parse(text))).toBe(text)
  })
})

describe("documents built by hand", () => {
  const paragraph = (...runs: ReturnType<typeof run>[]): Block => ({ kind: "paragraph", runs })
  const roundTrips = (doc: Document) => {
    const text = write(doc)
    expect(parse(text), JSON.stringify(text)).toEqual(doc)
    expect(write(parse(text))).toBe(text)
  }

  test("text that looks like markdown is escaped and reads back as text", () => {
    roundTrips({ blocks: [paragraph(run("*star* _under_ [x] <tag> a & b ~t~ # h"))] })
  })

  test("text at a line start that would become a block is escaped", () => {
    const doc: Document = { blocks: [paragraph(run("# no\n- no\n> no\n1. no\n=== no"))] }
    roundTrips(doc)
    expect(write(doc).startsWith("#")).toBe(false)
  })

  test("a hard break inside a run survives", () => {
    roundTrips({ blocks: [paragraph(run("a\nb"))] })
  })

  test("a code fence is longer than a fence inside it", () => {
    roundTrips({ blocks: [{ kind: "code", info: "", text: "```\nx" }] })
  })

  test("a document with a heading, a list, a quote and code round trips", () => {
    roundTrips({
      blocks: [
        { kind: "heading", level: 2, runs: [run("Plan")] },
        {
          kind: "list",
          ordered: true,
          start: 1,
          loose: false,
          items: [
            { task: null, blocks: [paragraph(run("first"))] },
            { task: true, blocks: [paragraph(run("second"))] }
          ]
        },
        { kind: "quote", blocks: [paragraph(run("quoted"))] },
        { kind: "code", info: "rust", text: "let x = 1;" }
      ]
    })
  })

  test("spaces at the edges of a block survive", () => {
    roundTrips({
      blocks: [
        paragraph(run("trailing ")),
        paragraph(run("a \n b ")),
        { kind: "heading", level: 2, runs: [run("heading ")] },
        paragraph(run(" code ", { ...noMarks(), code: true }))
      ]
    })
  })
})
