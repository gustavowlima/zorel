import { describe, expect, test } from "vitest"
import { docPlaceholder, hintFor, HINTS } from "./placeholder"

describe("the empty-block hint", () => {
  const cases: Array<[string, string, number, boolean]> = [
    ["a paragraph in the document", "paragraph", 0, true],
    ["heading 1", "heading", 1, true],
    ["heading 3", "heading", 3, true],
    ["heading 5", "heading", 5, false],
    ["a code block", "codeBlock", 0, false]
  ]
  for (const [name, type, level, shown] of cases) test(`${name} ${shown ? "shows" : "does not show"} a hint`, () => expect(hintFor(type, { level }) !== "").toBe(shown))
  test("the texts say the slash and the heading level", () => {
    expect(hintFor("paragraph", { level: 0 })).toMatch(/\//)
    expect(hintFor("heading", { level: 2 })).toMatch(/2/)
    expect(Object.keys(HINTS).sort()).toEqual(["heading", "paragraph"])
  })
})

test("the hint is not limited to the line under the caret", () => {
  expect((docPlaceholder() as unknown as { options: { showOnlyCurrent: boolean } }).options.showOnlyCurrent).toBe(false)
})
