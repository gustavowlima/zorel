import { expect, test } from "bun:test"
import type { DocModel } from "./doc-model"
import { docTargetBlocks, docToSvg } from "./doc-svg"
import type { PMNode } from "./prose"

const text = (t: string): PMNode => ({ type: "text", text: t })
const p = (t: string): PMNode => ({ type: "paragraph", content: [text(t)] })
const h = (level: number, t: string, id?: string): PMNode => ({ type: "heading", attrs: { level, ...(id && { id }) }, content: [text(t)] })
const tree = (...content: PMNode[]): PMNode => ({ type: "doc", content })
const model: DocModel = {
  pages: [
    { id: "p1", title: "", tree: tree(p("intro"), h(1, "Goals", "aaaaaaaa"), p("one"), h(2, "Sub", "bbbbbbbb"), p("two"), h(1, "Next", "cccccccc"), p("three")) },
    { id: "pg2", title: "Two", tree: tree(p("other page")) }
  ]
}

test("targets: page, section (heading until the next of the same or higher level), block, and what is not there", () => {
  expect(docTargetBlocks(model)?.length).toBe(7)
  expect(docTargetBlocks(model, { kind: "page", id: "pg2" })?.map((b) => b.type)).toEqual(["paragraph"])
  expect(docTargetBlocks(model, { kind: "section", id: "s1" })?.map((b) => b.type)).toEqual(["heading", "paragraph", "heading", "paragraph"])
  expect(docTargetBlocks(model, { kind: "block", id: "bbbbbbbb" })?.[0]?.attrs?.level).toBe(2)
  expect(docTargetBlocks(model, { kind: "page", id: "nope" })).toBeUndefined()
  expect(docTargetBlocks(model, { kind: "section", id: "s9" })).toBeUndefined()
  expect(docTargetBlocks(model, { kind: "block", id: "zzzzzzzz" })).toBeUndefined()
  expect(docTargetBlocks(model, { kind: "frame", id: "f" })).toBeUndefined()
})

test("a section addressed as pageId/sectionId resolves on that page; a bare id falls back to the first page", () => {
  const two: DocModel = { pages: [{ id: "a", title: "", tree: tree(h(1, "A1", "x"), p("on a")) }, { id: "b", title: "", tree: tree(h(1, "B1", "x"), p("on b")) }] }
  const texts = (id: string) => docTargetBlocks(two, { kind: "section", id })?.map((b) => b.content?.[0]?.text)
  expect(texts("b/s1")).toEqual(["B1", "on b"])
  expect(texts("a/s1")).toEqual(["A1", "on a"])
  expect(texts("s1")).toEqual(["A1", "on a"])
  expect(texts("c/s1")).toBeUndefined()
  expect(texts("b/s9")).toBeUndefined()
})

test("the svg carries the text, escaped, with headings bold and lists marked; equal input gives equal bytes", () => {
  const blocks = [h(1, "A <b> & c"), p("hello world"), { type: "bulletList", content: [{ type: "listItem", content: [p("item")] }] }, { type: "image" }, { type: "embed" }]
  const a = docToSvg(blocks, 480)
  expect(a.svg).toContain("A &lt;b&gt; &amp; c")
  expect(a.svg).toContain('font-weight="700"')
  expect(a.svg).toContain("• item")
  expect(a.svg).toContain("[image]")
  expect(a.svg).toContain("[embed: artifact]")
  expect(a.w).toBe(480)
  expect(docToSvg(blocks, 480).svg).toBe(a.svg)
  expect(docToSvg(blocks, 240).svg).not.toBe(a.svg)
})

test("long text wraps, and a very long document is cut at the maximum height with an ellipsis", () => {
  const many = Array.from({ length: 200 }, (_, i) => p(`line ${i}`))
  const r = docToSvg(many, 480)
  expect(r.h).toBeLessThanOrEqual(640)
  expect(r.svg).toContain("…")
  const wrapped = docToSvg([p("word ".repeat(80))], 200)
  expect((wrapped.svg.match(/<text /g) ?? []).length).toBeGreaterThan(3)
})

test("an empty selection is a small blank card", () => {
  const r = docToSvg([], 480)
  expect(r.h).toBe(48)
  expect(r.svg).not.toContain("<text")
})
