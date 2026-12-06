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
