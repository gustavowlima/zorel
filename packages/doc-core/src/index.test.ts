import { expect, test } from "bun:test"
import { applyOps, outline, parse, sections, textDiff, toTree, write } from "./index"
import { markdownOfBlocks } from "./outline"

const DOC = "Intro line\n\n# One\n\nalpha beta\n\n## Sub\n\ngamma\n\n# Two\n\ndelta beta\n"
const tree = () => toTree(parse(DOC))
const text = (t: ReturnType<typeof tree>) => markdownOfBlocks(t.content ?? [])

test("sections nest by heading level and start with a preface", () => {
  expect(sections(tree()).map((s) => [s.id, s.level, s.title])).toEqual([["s0", 0, ""], ["s1", 1, "One"], ["s2", 2, "Sub"], ["s3", 1, "Two"]])
  const one = sections(tree())[1]!
  expect(one.end - one.start).toBe(4) // heading, paragraph, sub heading, paragraph
})

test("outline lists headings with sizes, one section as Markdown, caps, and names valid ids on a miss", () => {
  expect(outline(tree()).split("\n")).toHaveLength(4)
  expect(outline(tree(), { section: "s2" })).toBe("## Sub\n\ngamma\n")
  expect(outline(tree(), { maxChars: 10 })).toContain("cut at 10")
  expect(() => outline(tree(), { section: "s9" })).toThrow("s0, s1, s2, s3")
})

const run = (...ops: Parameters<typeof applyOps>[1]) => {
  const r = applyOps(tree(), ops)
  return r.ok ? text(r.doc) : r.error
}

test("replace_section replaces a heading with its nested sections", () => {
  expect(run({ op: "replace_section", section: "s1", markdown: "# Uno\n\nnovo" })).toBe("Intro line\n\n# Uno\n\nnovo\n\n# Two\n\ndelta beta\n")
})
test("insert_after goes after the section's last block", () => {
  expect(run({ op: "insert_after", section: "s2", markdown: "extra" })).toContain("gamma\n\nextra\n\n# Two")
})
test("replace_text needs exactly one match in scope", () => {
  expect(run({ op: "replace_text", find: "alpha", replace: "ALFA" })).toContain("ALFA beta")
  expect(run({ op: "replace_text", find: "beta", replace: "x" })).toContain("2 times")
  expect(run({ op: "replace_text", find: "beta", replace: "x", section: "s3" })).toContain("delta x")
  expect(run({ op: "replace_text", find: "nope", replace: "x" })).toContain("not found")
})
test("replace_text reads its replacement as Markdown: marks in the line, new blocks after it, text as given in code", () => {
  const on = (source: string, find: string, replace: string) => {
    const r = applyOps(toTree(parse(source)), [{ op: "replace_text", find, replace }])
    return r.ok ? text(r.doc) : r.error
  }
  expect(on("one two three", "two", "**2**")).toBe("one **2** three\n")
  expect(on("one two three", "two ", "_2_ ")).toBe("one *2* three\n")
  expect(on("made by Ana.\n\n# Next", "made by Ana.", "made by Ana.\n\n**Date:** today")).toBe("made by Ana.\n\n**Date:** today\n\n# Next\n")
  expect(on("start middle end", "middle", "a\n\n- b")).toBe("start a\n\n- b\n\nend\n")
  expect(on("- one\n- two", "one", "1\n\nmore")).toContain("- 1\n\n  more")
  expect(on("**bold word**", "word", "text")).toBe("**bold text**\n")
  expect(on("```\na = b\n```", "b", "**c**\nd")).toContain("a = **c**\nd")
  expect(on("see item", "item", "1. x")).toContain("see 1. x")
  expect(on("one two", " two", "")).toBe("one\n")
})
test("append adds blocks at the end and fills an empty document", () => {
  expect(run({ op: "append", markdown: "# Three" })).toEndWith("delta beta\n\n# Three\n")
  const r = applyOps(toTree(parse("")), [{ op: "append", markdown: "hello" }])
  expect(r.ok && text(r.doc)).toBe("hello\n")
})
test("a failing op fails the batch and leaves the input alone", () => {
  const input = tree()
  const before = JSON.stringify(input)
  expect(applyOps(input, [{ op: "append", markdown: "x" }, { op: "replace_section", section: "s9", markdown: "y" }].map((o) => o as never)).ok).toBe(false)
  expect(JSON.stringify(input)).toBe(before)
})

test("textDiff marks added, removed and unchanged lines", () => {
  expect(textDiff("a\nb\nc", "a\nx\nc\nd")).toEqual([
    { kind: "same", text: "a" }, { kind: "del", text: "b" }, { kind: "add", text: "x" }, { kind: "same", text: "c" }, { kind: "add", text: "d" }
  ])
  expect(textDiff("", "a")).toEqual([{ kind: "add", text: "a" }])
  expect(textDiff("same", "same")).toEqual([{ kind: "same", text: "same" }])
})

test("data_table puts a table block after a section and remove_data_table takes it off; a missing one fails the batch", () => {
  const added = run({ op: "data_table", table: "t1", after: "s1" })
  expect(added).toContain('<!--zref:{"artifact":"t1","as":"table"}-->')
  expect(added.indexOf("zref")).toBeLessThan(added.indexOf("# Two"))
  const first = applyOps(tree(), [{ op: "data_table", table: "t1" }])
  if (!first.ok) throw new Error(first.error)
  const removed = applyOps(first.doc, [{ op: "remove_data_table", table: "t1" }])
  expect(removed.ok && text(removed.doc)).not.toContain("zref")
  const missing = applyOps(first.doc, [{ op: "remove_data_table", table: "nope" }])
  expect(!missing.ok && missing.error).toContain("No data table")
})
