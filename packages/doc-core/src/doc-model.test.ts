import { describe, expect, test } from "bun:test"
import { ensureIds, headingsOf, hashId, linkedBlocks, pruneIds } from "./block-ids"
import { applyDocOps, decodeDoc, type DocModel, encodeDoc, newModel } from "./doc-model"
import { formatRef, parseRef } from "./links"
import { markdownOf, treeOf } from "./editor"

const model = (...pages: Array<[string, string, string]>): DocModel => ({ pages: pages.map(([id, title, md]) => ({ id, title, tree: ensureIds(treeOf(md, true), id) })) })
const text = (m: DocModel) => encodeDoc(m).text

describe("saved version", () => {
  test("one unnamed page is the same Markdown a single-page document always saved", () => {
    const md = "# Plan\n\nHello **world**.\n"
    const saved = encodeDoc(decodeDoc(md))
    expect(saved).toEqual({ text: md, contentType: "text/markdown" })
  })
  test("pages are JSON with a fixed key order and round-trip", () => {
    const m = model(["p1", "Intro", "# A\n\none"], ["k3f9aa", "Plan", "two"])
    const saved = encodeDoc(m)
    expect(saved.contentType).toBe("application/json")
    expect(saved.text).toBe('{"format":"zorel-doc","version":1,"pages":[{"id":"p1","title":"Intro","markdown":"# A\\n\\none\\n"},{"id":"k3f9aa","title":"Plan","markdown":"two\\n"}]}\n')
    expect(text(decodeDoc(saved.text))).toBe(saved.text)
  })
  test("one page with a name is still JSON, so the name survives", () => {
    expect(encodeDoc(model(["p1", "Notes", "x"])).contentType).toBe("application/json")
  })
  const bad = ['{"format":"zorel-doc","version":2,"pages":[]}', '{"format":"zorel-doc","version":1,"pages":[]}', '{"format":"zorel-doc","version":1,"pages":[{"id":"BAD ID","title":"","markdown":""}]}', '{"format":"zorel-doc","version":1,"pages":[{"id":"p1","title":"","markdown":""},{"id":"p1","title":"","markdown":""}]}']
  for (const source of bad) test(`refuses ${source.slice(0, 60)}`, () => expect(() => decodeDoc(source)).toThrow())
  test("JSON that is not a zorel-doc is just Markdown", () => expect(decodeDoc('{"a":1}').pages).toHaveLength(1))
})

describe("stable ids and links", () => {
  test("a heading keeps its id in the Markdown only when a link points at it", () => {
    const first = model(["p1", "A", "# Goals\n\n# Risks"])
    const [goals, risks] = headingsOf(first.pages[0]!.tree)
    expect(text(first)).not.toContain("zid")
    const link = `[see](${formatRef({ artifact: "doc1", page: "p1", block: risks!.id })})`
    const withLink: DocModel = { pages: [{ ...first.pages[0]!, tree: { ...first.pages[0]!.tree, content: [...first.pages[0]!.tree.content!, { type: "paragraph", content: [{ type: "text", text: "see", marks: [{ type: "link", attrs: { href: formatRef({ artifact: "doc1", page: "p1", block: risks!.id }) } }] }] }] } }] }
    const saved = text(withLink)
    expect(saved).toContain(`## `.slice(0, 0) + `# Risks <!--zid:${risks!.id}-->`)
    expect(saved).not.toContain(goals!.id)
    expect(link).toContain(risks!.id)
    // The id survives the round trip; the unlinked heading gets the same deterministic id again.
    const back = decodeDoc(saved)
    expect(headingsOf(back.pages[0]!.tree).map((h) => h.id)).toEqual([goals!.id, risks!.id])
  })
  test("ids are deterministic and unique", () => {
    const a = ensureIds(treeOf("# Same\n\n# Same", true), "p1")
    const found = headingsOf(a).map((h) => h.id)
    expect(new Set(found).size).toBe(2)
    expect(headingsOf(ensureIds(treeOf("# Same\n\n# Same", true), "p1")).map((h) => h.id)).toEqual(found)
    expect(hashId("x")).toMatch(/^[a-z0-9]{8}$/)
  })
  test("pruneIds drops every id but the kept ones", () => {
    const tree = ensureIds(treeOf("# A\n\n# B", true), "p1")
    const [a, b] = headingsOf(tree)
    expect(headingsOf(pruneIds(tree, new Set([b!.id]))).map((h) => h.id)).toEqual([b!.id])
    expect(a).toBeDefined()
  })
  const refs: Array<[string, boolean]> = [
    ["zorel://artifact/abc123", true],
    ["zorel://artifact/abc123#page=p1", true],
    ["zorel://artifact/abc123#page=p1&block=h1h1h1h1", true],
    ["zorel://artifact/abc123#block=ABC", false],
    ["zorel://artifact/abc123#foo=bar", false],
    ["zorel://artifact/", false],
    ["zorel://other/abc", false],
    ["javascript:alert(1)", false]
  ]
  for (const [href, ok] of refs) test(`parseRef(${href}) ${ok ? "reads" : "refuses"}`, () => expect(parseRef(href) !== null).toBe(ok))
  test("formatRef and parseRef agree; linkedBlocks reads them from the text", () => {
    const ref = { artifact: "a1", page: "p1", block: "abcd1234" }
    expect(parseRef(formatRef(ref))).toEqual(ref)
    const tree = treeOf(`[x](${formatRef(ref)})`, true)
    expect([...linkedBlocks(tree)]).toEqual(["abcd1234"])
  })
})

describe("collapsible sections", () => {
  const md = "Before\n\n<details>\n<summary>More</summary>\n\nInside **bold**\n\n<details>\n<summary>Deeper</summary>\n\nx\n\n</details>\n\n</details>\n\nAfter\n"
  test("read as a section with a summary and nested sections, written back the same", () => {
    const tree = treeOf(md, true)
    expect(tree.content!.map((n) => n.type)).toEqual(["paragraph", "details", "paragraph"])
    expect(tree.content![1]!.content![0]!.type).toBe("detailsSummary")
    expect(markdownOf({ getJSON: () => tree } as never)).toBe(md)
  })
  test("an opening with no end, or with other attributes, stays source", () => {
    expect(treeOf("<details>\n<summary>x</summary>\n\ntext\n", true).content!.some((n) => n.type === "details")).toBe(false)
    expect(treeOf('<details open>\n<summary>x</summary>\n\ntext\n\n</details>\n', true).content!.some((n) => n.type === "details")).toBe(false)
  })
  test("a plain (memory) page keeps it as source", () => expect(treeOf(md).content!.some((n) => n.type === "details")).toBe(false))
})

describe("agent ops on pages", () => {
  const base = () => model(["p1", "One", "# A\n\nalpha"], ["k3f9aa", "Two", "beta"])
  const run = (m: DocModel, ...ops: Parameters<typeof applyDocOps>[1][number][]) => {
    const r = applyDocOps(m, ops)
    if (!r.ok) throw new Error(r.error)
    return r.model
  }
  test("content ops go to the named page, the first by default", () => {
    expect(decodeDoc(text(run(base(), { op: "append", markdown: "gamma", page: "k3f9aa" }))).pages[1]!.tree.content!.length).toBe(2)
    expect(decodeDoc(text(run(base(), { op: "append", markdown: "gamma" }))).pages[0]!.tree.content!.length).toBe(3)
  })
  test("add, rename, reorder, delete", () => {
    const added = run(base(), { op: "add_page", title: "Three", markdown: "# C\n\nc" })
    expect(added.pages.map((p) => p.title)).toEqual(["One", "Two", "Three"])
    const id = added.pages[2]!.id
    const renamed = run(added, { op: "rename_page", page: id, title: "3" }, { op: "reorder_pages", order: [id, "p1", "k3f9aa"] })
    expect(renamed.pages.map((p) => p.title)).toEqual(["3", "One", "Two"])
    expect(run(renamed, { op: "delete_page", page: "p1" }).pages.map((p) => p.id)).toEqual([id, "k3f9aa"])
  })
  const failing: Array<[string, Parameters<typeof applyDocOps>[1]]> = [
    ["an unknown page", [{ op: "append", markdown: "x", page: "nope" }]],
    ["deleting the same page twice", [{ op: "delete_page", page: "p1" }, { op: "delete_page", page: "p1" }]],
    ["a bad reorder", [{ op: "reorder_pages", order: ["p1"] }]]
  ]
  for (const [name, ops] of failing) test(`${name} fails the whole batch and changes nothing`, () => {
    const m = base()
    expect(applyDocOps(m, [{ op: "add_page", title: "Z" }, ...ops]).ok).toBe(false)
    expect(m.pages).toHaveLength(2)
  })
  test("a new model has one unnamed page", () => expect(newModel().pages).toHaveLength(1))
})

import { diffDocs } from "./doc-diff"
describe("diff of two versions", () => {
  test("pages are matched by id: changed, same, added, removed", () => {
    const a = model(["p1", "One", "a"], ["k3f9aa", "Two", "b"])
    const b = model(["p1", "One", "a2"], ["zz99zz", "Three", "c"])
    expect(diffDocs(a, b).map((d) => [d.id, d.status])).toEqual([["p1", "changed"], ["zz99zz", "added"], ["k3f9aa", "removed"]])
    expect(diffDocs(a, a).every((d) => d.status === "same")).toBe(true)
  })
})
