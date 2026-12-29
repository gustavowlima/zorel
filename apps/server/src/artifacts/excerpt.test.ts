import { describe, expect, spyOn, test } from "bun:test"
import { emptyBoard } from "@zorel/board-core"
import { writeBoard } from "@zorel/board-core/yjs"
import { Effect } from "effect"
import * as Y from "yjs"
import { DOC_EXCERPT_CHARS, docExcerpt, excerptOf, sheetExcerpt, tableExcerpt } from "./excerpt"
import { KIND_ADAPTERS } from "./kinds/index"

const bytes = (text: string) => ({ bytes: new TextEncoder().encode(text), contentType: "text/markdown" })
const fresh = (kind: "document" | "sheet" | "board") => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, KIND_ADAPTERS[kind].empty())
  return doc
}

describe("card excerpts", () => {
  test("a table keeps its real field names, ticks and select options with their colours", () => {
    const table = {
      fields: [{ id: "a", name: "Task", type: "text" }, { id: "b", name: "State", type: "select", options: [{ id: "o1", label: "Doing", color: "blue" }] }, { id: "c", name: "Done", type: "checkbox" }],
      records: [{ id: "r1", cells: { a: "Ship it", b: "o1", c: true }, createdAt: 0, createdBy: "x" }],
      views: []
    }
    const out = JSON.parse(tableExcerpt(bytes(JSON.stringify({ format: "zorel-table", version: 1, ...table }))))
    expect(out.cols.map((c: { n: string }) => c.n)).toEqual(["Task", "State", "Done"])
    expect(out.rows).toEqual([["Ship it", ["Doing", "blue"], true]])
  })
  test("a document keeps its first lines, without block ids, cut at a line end", () => {
    const long = `# Plan <!--zid:abcd1234-->\n\n${"word ".repeat(40)}\n\n${"more ".repeat(100)}\n`
    const out = docExcerpt(bytes(long))
    expect(out.startsWith("# Plan")).toBe(true)
    expect(out).not.toContain("zid")
    expect(out.length).toBeLessThanOrEqual(DOC_EXCERPT_CHARS)
  })
  test("a multi-page document gives its first page", () => {
    const file = JSON.stringify({ format: "zorel-doc", version: 1, pages: [{ id: "p1", title: "A", markdown: "first page\n" }, { id: "k3f9aa", title: "B", markdown: "second\n" }] })
    expect(docExcerpt(bytes(file))).toBe("first page")
  })
  test("a sheet gives the top-left of its first tab as rows of text; garbage gives none", () => {
    const doc = fresh("sheet")
    const snap = KIND_ADAPTERS.sheet.toSnapshot(doc)
    expect(Array.isArray(JSON.parse(sheetExcerpt(snap) || "[]"))).toBe(true)
    expect(sheetExcerpt(bytes("nope"))).toBe("")
  })
  test("a board gives its SVG when small; every kind answers a string", async () => {
    for (const kind of ["document", "sheet", "board"] as const) {
      const doc = fresh(kind)
      const out = await Effect.runPromise(excerptOf(kind, KIND_ADAPTERS[kind].toSnapshot(doc), doc))
      expect(typeof out).toBe("string")
      if (kind === "board" && out) expect(out.startsWith("<svg")).toBe(true)
    }
  })
})

test("a board with too many elements to fit a card is not drawn at all", async () => {
  const doc = fresh("board")
  const note = (i: number) => ({ id: `n${i}`, type: "note" as const, x: i * 10, y: 0, w: 100, h: 100, rotation: 0, frameId: null, style: { color: "default" as const }, text: "" })
  writeBoard(doc, emptyBoard(), { ...emptyBoard(), elements: Array.from({ length: 151 }, (_, i) => note(i)) }, "test")
  const draw = spyOn(KIND_ADAPTERS.board, "preview")
  try {
    expect(await Effect.runPromise(excerptOf("board", KIND_ADAPTERS.board.toSnapshot(doc), doc))).toBe("")
    expect(draw).not.toHaveBeenCalled()
  } finally {
    draw.mockRestore()
  }
})
