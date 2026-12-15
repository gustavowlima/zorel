import { expect, test } from "bun:test"
import type { ArtifactRef } from "@zorel/contracts/refs"
import { holdsRefs, refRows, refsOf, treeRefs } from "./refs-index.ts"
import { boardBytes, boardWithEmbeds, DOC_TEXT, refJson } from "./test-fixtures.ts"

const enc = (s: string) => new TextEncoder().encode(s)

test("a board's embed elements give their references; other elements, bad refs and bad JSON give none", () => {
  const withEmbeds = boardWithEmbeds(refJson("a1"), refJson("a2", { kind: "page", id: "p1" }))
  expect(refsOf("board", withEmbeds)).toEqual([refJson("a1"), refJson("a2", { kind: "page", id: "p1" })])
  expect(refsOf("board", boardBytes())).toEqual([])
  expect(refsOf("board", enc(JSON.stringify({ elements: [{ type: "embed", ref: { nope: 1 } }, { type: "embed" }, { type: "note", ref: refJson("x") }] })))).toEqual([])
  expect(refsOf("board", enc("not json"))).toEqual([])
  expect(refsOf("board", new Uint8Array())).toEqual([])
})

test("a document's embed nodes give their references, at any depth", () => {
  const node = (ref: unknown) => ({ type: "embed", attrs: { ref } })
  const tree = { type: "doc", content: [{ type: "paragraph" }, node(refJson("a1", { kind: "frame", id: "f" })), { type: "blockquote", content: [node(refJson("a2")), node({ bad: true })] }] }
  expect(treeRefs(tree)).toEqual([refJson("a1", { kind: "frame", id: "f" }), refJson("a2")])
  expect(refsOf("document", enc(DOC_TEXT))).toEqual([])
  expect(refsOf("document", enc(""))).toEqual([])
})

test("an inline data table counts as a use of its table (stored without a mode: it follows its source)", () => {
  const tree = { type: "doc", content: [{ type: "dataTable", attrs: { ref: { artifact: "t1" } } }, { type: "embed", attrs: { ref: refJson("a1") } }] }
  expect(treeRefs(tree).map((r) => [r.artifact, r.mode])).toEqual([["t1", "live"], ["a1", refJson("a1").mode]])
})

test("kinds without embeds hold none", () => {
  expect(holdsRefs("board") && holdsRefs("document")).toBe(true)
  expect(holdsRefs("sheet") || holdsRefs("file") || holdsRefs("table")).toBe(false) // a table embeds nothing
  expect(refsOf("sheet", boardWithEmbeds(refJson("a1")))).toEqual([])
})

test("rows: one per distinct local target, foreign origins left out, a whole artifact has no target", () => {
  const refs: ArtifactRef[] = [refJson("a"), refJson("a"), refJson("a", { kind: "page", id: "p1" }), refJson("a", { kind: "page", id: "p1" }), { ...refJson("b"), origin: "https://x" }]
  expect(refRows(refs, 7)).toEqual([
    { toArtifact: "a", targetKind: null, targetId: null, createdAt: 7 },
    { toArtifact: "a", targetKind: "page", targetId: "p1", createdAt: 7 }
  ])
})
