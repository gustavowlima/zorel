import { describe, expect, test } from "bun:test"
import { Effect } from "effect"
import * as Y from "yjs"
import { docAdapter } from "./doc.ts"
import { kindAdapterContract } from "./kind-adapter.contract.ts"
import { KIND_ADAPTERS } from "./index.ts"

kindAdapterContract(docAdapter, {
  valid: [{ op: "append", markdown: "# Plan\n\nFirst paragraph.\n\n## Risks\n\nNone yet." }],
  invalid: [{ op: "replace_section", section: "s99", markdown: "x" }]
})

const who = { type: "person", id: "p1" } as const
const open = () => {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, docAdapter.empty())
  return doc
}
const md = (doc: Y.Doc) => new TextDecoder().decode(docAdapter.toSnapshot(doc).bytes)

describe("document adapter", () => {
  test("is the registered adapter for documents", () => expect(KIND_ADAPTERS.document).toBe(docAdapter))
  test("the snapshot is Markdown", () => {
    const doc = open()
    Effect.runSync(docAdapter.apply(doc, [{ op: "append", markdown: "# Plan\n\nHello **world**." }], who))
    expect(md(doc).trim()).toBe("# Plan\n\nHello **world**.")
  })
  test("tables, images, underline and fonts survive a saved version and a restore", () => {
    const text =
      '# Plan\n\n| a | b |\n| :--- | ---: |\n| 1 | **2** |\n\n![logo](/api/artifacts/x/bytes)\n\n<span style="font-family:Georgia;font-size:24px"><u>big</u></span> text\n'
    const doc = open()
    Effect.runSync(docAdapter.fromSnapshot(doc, new TextEncoder().encode(text), who))
    expect(md(doc)).toBe(text)
    const restored = open()
    Effect.runSync(docAdapter.fromSnapshot(restored, docAdapter.toSnapshot(doc).bytes, who))
    expect(md(restored)).toBe(text)
  })
  test("live fields survive a saved version, a restore and an agent's append; the outline shows the token", () => {
    const text = "Updated {{updatedAt}} by {{lastEditor}}, not \\{{today}}.\n"
    const doc = open()
    Effect.runSync(docAdapter.fromSnapshot(doc, new TextEncoder().encode(text), who))
    expect(md(doc)).toBe(text)
    Effect.runSync(docAdapter.apply(doc, [{ op: "append", markdown: "Created {{createdAt}}" }], who))
    expect(md(doc)).toBe(text + "\nCreated {{createdAt}}\n")
    expect(JSON.stringify(docAdapter.outline(doc, { section: "s0" }))).toContain("{{updatedAt}}")
  })
  test("an agent can write a table and the outline reads it back", () => {
    const doc = open()
    Effect.runSync(docAdapter.apply(doc, [{ op: "append", markdown: "| a | b |\n| - | - |\n| 1 | 2 |" }], who))
    expect(md(doc)).toBe("| a | b |\n| - | - |\n| 1 | 2 |\n")
  })
  test("the outline lists sections and reads one", () => {
    const doc = open()
    Effect.runSync(docAdapter.apply(doc, [{ op: "append", markdown: "# A\n\none\n\n# B\n\ntwo" }], who))
    expect(docAdapter.outline(doc, {})).toContain("s2 # B")
    expect(docAdapter.outline(doc, { section: "s2" }).trim()).toBe("# B\n\ntwo")
  })
  test("an edit is a diff: untouched blocks keep their Yjs identity", () => {
    const doc = open()
    Effect.runSync(docAdapter.apply(doc, [{ op: "append", markdown: "# A\n\none\n\n# B\n\ntwo" }], who))
    const fragment = doc.getXmlFragment("default")
    const first = fragment.get(0)
    Effect.runSync(docAdapter.apply(doc, [{ op: "replace_text", find: "two", replace: "three" }], who))
    expect(fragment.get(0)).toBe(first)
    expect(md(doc)).toContain("three")
  })
  test("a text edit that matches twice fails and lists the outline", () => {
    const doc = open()
    Effect.runSync(docAdapter.apply(doc, [{ op: "append", markdown: "same\n\nsame" }], who))
    const failed = Effect.runSync(Effect.flip(docAdapter.apply(doc, [{ op: "replace_text", find: "same", replace: "x" }], who)))
    expect(failed.message).toContain("2 times")
    expect(failed.outline).toBeDefined()
  })
})

describe("document pages", () => {
  const run = (doc: Y.Doc, ...ops: Parameters<typeof docAdapter.apply>[1][number][]) => Effect.runSync(docAdapter.apply(doc, ops, who))
  const saved = (doc: Y.Doc) => docAdapter.toSnapshot(doc)

  test("a new document is one unnamed page saved as plain Markdown", () => {
    const doc = open()
    run(doc, { op: "append", markdown: "# A\n\nx" })
    expect(saved(doc).contentType).toBe("text/markdown")
    expect(md(doc)).toBe("# A\n\nx\n")
  })
  test("an old document with no page structure opens as one page and takes a second one", () => {
    const legacy = new Y.Doc()
    Effect.runSync(docAdapter.fromSnapshot(legacy, new TextEncoder().encode("# Old\n\ntext\n"), who))
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(legacy))
    run(doc, { op: "add_page", title: "Two", markdown: "second" })
    const text = md(doc)
    expect(saved(doc).contentType).toBe("application/json")
    expect(JSON.parse(text).pages.map((p: { title: string }) => p.title)).toEqual(["", "Two"])
    expect(JSON.parse(text).pages[0].markdown).toBe("# Old\n\ntext\n")
  })
  test("pages edit, reorder and delete through ops; the outline lists them", () => {
    const doc = open()
    run(doc, { op: "append", markdown: "# One" }, { op: "add_page", title: "Two", markdown: "# Deux\n\nb" })
    const two = JSON.parse(md(doc)).pages[1].id as string
    run(doc, { op: "append", markdown: "more", page: two })
    expect(docAdapter.outline(doc, {})).toContain(`  ${two} "Two"`)
    expect(docAdapter.outline(doc, { page: two })).toContain("s1 # Deux")
    run(doc, { op: "reorder_pages", order: [two, "p1"] })
    expect(JSON.parse(md(doc)).pages[0].id).toBe(two)
    run(doc, { op: "delete_page", page: "p1" })
    expect(JSON.parse(md(doc)).pages.map((p: { id: string }) => p.id)).toEqual([two])
    expect(() => run(doc, { op: "delete_page", page: two })).toThrow()
  })
  test("a saved version with pages restores into a live document, ids and all", () => {
    const doc = open()
    run(doc, { op: "append", markdown: "# One" }, { op: "add_page", title: "Two", markdown: "second" })
    const version = saved(doc)
    run(doc, { op: "add_page", title: "Three" }, { op: "append", markdown: "changed" })
    Effect.runSync(docAdapter.fromSnapshot(doc, version.bytes, who))
    expect(md(doc)).toBe(new TextDecoder().decode(version.bytes))
  })
  test("restoring a single-page Markdown version drops the other pages", () => {
    const doc = open()
    run(doc, { op: "add_page", title: "Two" })
    Effect.runSync(docAdapter.fromSnapshot(doc, new TextEncoder().encode("plain\n"), who))
    expect(md(doc)).toBe("plain\n")
  })
  test("links and collapsible sections survive a version; only the linked heading keeps its id", () => {
    const doc = open()
    const plain = "# Goals\n\n<details>\n<summary>More</summary>\n\ninside\n\n</details>\n"
    Effect.runSync(docAdapter.fromSnapshot(doc, new TextEncoder().encode(plain), who))
    expect(md(doc)).toBe(plain)
    const withId = "# Goals <!--zid:abcd1234-->\n\n[go](zorel://artifact/a1#page=p1&block=abcd1234)\n"
    Effect.runSync(docAdapter.fromSnapshot(doc, new TextEncoder().encode(withId), who))
    expect(md(doc)).toBe(withId)
  })
})
