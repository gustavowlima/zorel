// Find in the document: matches across inline marks, case, the counter's source, replace and the decorations.
import { Editor } from "@tiptap/core"
import { createExtensions } from "@zorel/doc-core"
import { afterEach, expect, test } from "vitest"
import { DocFind, findState, replaceCurrent, replaceEvery, setFind, stepFind } from "./find"

let editor: Editor
afterEach(() => editor?.destroy())
const open = (content: object[]) => (editor = new Editor({ extensions: [...createExtensions(undefined, { rich: true }).map((e) => (e.name === "starterKit" ? e.configure({ undoRedo: false }) : e)), DocFind], content: { type: "doc", content } }))
const para = (...parts: object[]) => ({ type: "paragraph", content: parts })
const text = (value: string, marks?: string[]) => ({ type: "text", text: value, ...(marks ? { marks: marks.map((type) => ({ type })) } : {}) })
const hits = () => editor.view.dom.querySelectorAll(".doc-find-hit")

test("matches run across marks inside a word", () => {
  open([para(text("a ca"), text("t", ["bold"]), text("s and a Cat"))])
  setFind(editor, "cat", false)
  expect(findState(editor.state).matches).toHaveLength(2)
  // The first match is cut by the bold mark into two spans: the DOM has three pieces for two matches.
  expect(Array.from(hits(), (el) => el.textContent).join("")).toBe("catCat")
  expect(Array.from(editor.view.dom.querySelectorAll(".doc-find-current"), (el) => el.textContent).join("")).toBe("cat")
})

test("match case, and a new query starts at the first match", () => {
  open([para(text("Cat cat CAT"))])
  setFind(editor, "cat", true)
  expect(findState(editor.state).matches).toHaveLength(1)
  setFind(editor, "cat", false)
  stepFind(editor, 1)
  expect(findState(editor.state).at).toBe(1)
  setFind(editor, "cat", false)
  expect(findState(editor.state).at).toBe(0)
})

test("next wraps and previous goes back", () => {
  open([para(text("x x x"))])
  setFind(editor, "x", false)
  stepFind(editor, -1)
  expect(findState(editor.state).at).toBe(2)
  stepFind(editor, 1)
  expect(findState(editor.state).at).toBe(0)
})

test("matches are found in every block and an object counts as one character", () => {
  open([para(text("one")), para(text("one two")), para(text("o"), { type: "hardBreak" }, text("ne"))])
  setFind(editor, "one", false)
  expect(findState(editor.state).matches).toHaveLength(2)
})

test("editing the text updates the matches; clearing the query clears them", () => {
  open([para(text("cat"))])
  setFind(editor, "cat", false)
  editor.commands.insertContentAt(4, " cat")
  expect(findState(editor.state).matches).toHaveLength(2)
  setFind(editor, "", false)
  expect(hits()).toHaveLength(0)
})

test("replace one steps to the next; replace all is a single change", () => {
  open([para(text("cat cat cat"))])
  setFind(editor, "cat", false)
  replaceCurrent(editor, "dog")
  expect(editor.getText()).toBe("dog cat cat")
  expect(findState(editor.state).matches).toHaveLength(2)
  replaceEvery(editor, "bird")
  expect(editor.getText()).toBe("dog bird bird")
})

test("a replacement that holds the query does not trap the current match", () => {
  open([para(text("cat cat"))])
  setFind(editor, "cat", false)
  replaceCurrent(editor, "cats")
  expect(findState(editor.state).at).toBe(1)
})
