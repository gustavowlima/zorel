import { describe, expect, test } from "bun:test"
import { embedComment, refOfComment } from "./embed"
import { parse, write } from "./markdown"
import { fromTree, toTree } from "./prose"
import { docToSvg } from "./doc-svg"

const ref = { artifact: "a1", target: { kind: "section", id: "p1/s2-->x" }, mode: "card" }

describe("embed block", () => {
  test("comment round trip, never closes early", () => {
    const text = embedComment(ref)
    expect(text.slice(4, -3)).not.toContain(">")
    expect(refOfComment(text)).toEqual(ref)
    expect(refOfComment("<!-- hello -->")).toBeUndefined()
    expect(refOfComment("<!--zref:{bad-->")).toBeUndefined()
  })
  test("markdown snapshot round trip is a fixed point (rich)", () => {
    const md = `Intro\n\n${embedComment(ref)}\n\nOutro\n`
    const doc = parse(md, { rich: true })
    expect(doc.blocks[1]).toEqual({ kind: "embed", ref })
    expect(write(doc)).toBe(md)
    expect(fromTree(toTree(doc, true))).toEqual(doc)
    expect(toTree(doc, true).content![1]).toEqual({ type: "embed", attrs: { ref } })
  })
  test("a plain reader keeps it as source", () => {
    expect(parse(embedComment(ref)).blocks[0]!.kind).toBe("raw")
  })
  test("svg draws a card line", () => {
    expect(docToSvg([{ type: "embed", attrs: { ref } }], 480).svg).toContain("[embed: section]")
  })
})

describe("data table block", () => {
  const table = { artifact: "t1", view: "v1" }
  test("the same comment line marked as a table round-trips as a fixed point and stays distinct from an embed", () => {
    const md = `Intro\n\n${embedComment({ ...table, as: "table" })}\n\n${embedComment(ref)}\n`
    const doc = parse(md, { rich: true })
    expect(doc.blocks[1]).toEqual({ kind: "dataTable", ref: table })
    expect(doc.blocks[2]).toEqual({ kind: "embed", ref })
    expect(write(doc)).toBe(md)
    expect(fromTree(toTree(doc, true))).toEqual(doc)
    expect(toTree(doc, true).content![1]).toEqual({ type: "dataTable", attrs: { ref: table } })
  })
  test("a plain reader keeps it as source; svg names it", () => {
    expect(parse(embedComment({ ...table, as: "table" })).blocks[0]!.kind).toBe("raw")
    expect(docToSvg([{ type: "dataTable", attrs: { ref: table } }], 480).svg).toContain("[data table]")
  })
})
