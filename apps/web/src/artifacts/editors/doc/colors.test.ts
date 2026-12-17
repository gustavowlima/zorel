import { Editor } from "@tiptap/core"
import { createExtensions } from "@zorel/doc-core"
import { afterEach, expect, test } from "vitest"
import { nameOf, PALETTE_ROWS, usedColors } from "./colors"

const made: Editor[] = []
afterEach(() => {
  for (const e of made.splice(0)) e.destroy()
})
const make = (content: object) => {
  const editor = new Editor({ element: document.createElement("div"), extensions: createExtensions(() => "done", { rich: true }), content })
  made.push(editor)
  return editor
}
const text = (t: string, attrs: object) => ({ type: "text", text: t, marks: [{ type: "textStyle", attrs }] })

test("the colours used are the document's text colours or highlights, the most used first", () => {
  const editor = make({ type: "doc", content: [{ type: "paragraph", content: [text("a", { color: "#ff8800" }), text("b", { color: "#00aaff", backgroundColor: "#ffe680" }), text("c", { color: "#ff8800" }), { type: "text", text: "plain" }] }] })
  expect(usedColors(editor.state.doc, "color")).toEqual(["#ff8800", "#00aaff"])
  expect(usedColors(editor.state.doc, "backgroundColor")).toEqual(["#ffe680"])
  expect(usedColors(make({ type: "doc", content: [{ type: "paragraph" }] }).state.doc, "color")).toEqual([])
})

test("the palette is hex (none first), named in the person's language, and any other hex is its own name", () => {
  expect(PALETTE_ROWS[0]![0]).toBe("none")
  for (const hex of [...PALETTE_ROWS[0]!.slice(1), ...PALETTE_ROWS[1]!]) expect(hex).toMatch(/^#[0-9a-f]{6}$/)
  expect(nameOf(PALETTE_ROWS[0]![1]!)).not.toMatch(/^#/)
  expect(nameOf("#123456")).toBe("#123456")
})
