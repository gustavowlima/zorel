import { expect, test } from "bun:test"
import { shownTitle, TITLE_MAX, titleOfMarkdown } from "./doc-title.ts"

test("the first heading wins, even after a paragraph", () => {
  expect(titleOfMarkdown("intro text\n\n## Plano **2027**\n\nmore")).toBe("Plano 2027")
})

test("without a heading the first line of text is the title, marks and tags removed", () => {
  expect(titleOfMarkdown('\n\n- [ ] <span style="color:#ff0000">Buy</span> [milk](https://x.y)\nnext')).toBe("Buy milk")
  expect(titleOfMarkdown("```\ncode\n```\n---\nReal line")).toBe("code")
  expect(titleOfMarkdown("   \n\n")).toBe("")
  expect(titleOfMarkdown("&#32;![photo](/a.png)\n\nAfter it")).toBe("After it")
  expect(titleOfMarkdown("# \n\nbody")).toBe("body")
})

test("a long first line is cut with an ellipsis", () => {
  const out = titleOfMarkdown("word ".repeat(60))
  expect(out.length).toBe(TITLE_MAX)
  expect(out.endsWith("…")).toBe(true)
})

test("only a placeholder name is replaced; a typed name never is", () => {
  const placeholders = ["Document", "Documento"]
  expect(shownTitle("Documento", "# Reunião", placeholders)).toBe("Reunião")
  expect(shownTitle("Documento", "", placeholders)).toBe("Documento")
  expect(shownTitle("Minha nota", "# Reunião", placeholders)).toBe("Minha nota")
})
