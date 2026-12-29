import { expect, test } from "bun:test"
import { docMarkdown } from "./doc"

test("a document of many pages reads as one Markdown text; a single page stays as it is", () => {
  const pages = [{ id: "p1", title: "", markdown: "Hello\n" }, { id: "p2", title: "Prices", markdown: "- one\n- two\n" }]
  expect(docMarkdown(JSON.stringify({ format: "zorel-doc", version: 1, pages }))).toBe("Hello\n\n# Prices\n\n- one\n- two\n")
  expect(docMarkdown("# Plan\n\ntext\n")).toBe("# Plan\n\ntext\n")
  expect(docMarkdown("{a note} that starts with a brace")).toBe("{a note} that starts with a brace")
})
