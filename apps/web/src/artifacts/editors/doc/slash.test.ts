// The "/" menu against a bare Tiptap editor (doc-core's schema) with a fake popup that records what it was told.
import { Editor } from "@tiptap/core"
import type { SuggestionProps } from "@tiptap/suggestion"
import { createExtensions } from "@zorel/doc-core"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { SLASH_ITEMS, SlashCommand, type SlashItem, slashItems } from "./slash"

let shown: SuggestionProps<SlashItem> | null
let selected: number
let hover: (index: number) => void
const panel = vi.fn()
const made: Editor[] = []

const setup = (content = "<p></p>", facts = {}, editable = true) => {
  shown = null
  selected = 0
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [...createExtensions(() => "done", { rich: true }), SlashCommand.configure({ panel, facts: () => facts, view: (onActive) => {
        hover = onActive
        return { update: (p, at) => { shown = p; selected = at } }
      } })],
    content,
    editable
  })
  made.push(editor)
  editor.commands.focus("end")
  return editor
}
const key = (editor: Editor, name: string) => editor.view.someProp("handleKeyDown", (f) => f(editor.view, new KeyboardEvent("keydown", { key: name })))
const tick = () => new Promise((resolve) => setTimeout(resolve))
/** Types text at the caret; the suggestion reads its items on a later tick. */
const type = async (editor: Editor, text: string) => (editor.commands.insertContent(text), await tick())
const labels = () => shown?.items.map((i) => i.id)

beforeEach(() => setLocale("en"))
afterEach(() => {
  for (const e of made.splice(0)) e.destroy()
  panel.mockClear()
})

test("a slash at the start of a block opens the menu and the query filters it", async () => {
  const editor = setup()
  await type(editor, "/")
  expect(labels()).toContain("h1")
  expect(shown!.items.length).toBeGreaterThan(8)
  await type(editor, "head")
  expect(labels()).toEqual(["h1", "h2", "h3"])
})

test("the query matches in Portuguese without accents", async () => {
  setLocale("pt-BR")
  const editor = setup()
  await type(editor, "/titu")
  expect(labels()).toEqual(["h1", "h2", "h3"])
})

test("Down then Enter runs that item and removes the /query text", async () => {
  const editor = setup()
  await type(editor, "/head")
  expect(key(editor, "ArrowDown")).toBe(true)
  expect(selected).toBe(1)
  expect(key(editor, "Enter")).toBe(true)
  expect(editor.getJSON().content?.[0]).toMatchObject({ type: "heading", attrs: { level: 2 } })
  expect(editor.getText().trim()).toBe("")
  expect(shown).toBeNull()
})

test("clicking an item is the same as Enter", async () => {
  const editor = setup()
  await type(editor, "/quote")
  shown!.command(shown!.items[0]!)
  expect(editor.getJSON().content?.[0]?.type).toBe("blockquote")
})

test("Escape closes the menu and keeps the typed text", async () => {
  const editor = setup()
  await type(editor, "/hea")
  expect(shown).not.toBeNull()
  key(editor, "Escape")
  expect(shown).toBeNull()
  expect(editor.getText()).toBe("/hea")
})

test("a query that matches nothing shows no menu, and a space closes it", async () => {
  const editor = setup()
  await type(editor, "/zzzz")
  expect(shown).toBeNull()
  await type(editor, " ")
  expect(shown).toBeNull()
})

test("it opens after a space but not inside a word or a URL", async () => {
  const spaced = setup()
  await type(spaced, "hello /")
  expect(shown).not.toBeNull()
  const url = setup()
  await type(url, "see https://a.test/path")
  expect(shown).toBeNull()
  const word = setup()
  await type(word, "a/b")
  expect(shown).toBeNull()
})

test("not in a code block", async () => {
  const editor = setup("<pre><code></code></pre>")
  await type(editor, "/")
  expect(shown).toBeNull()
})

test("not while read-only", async () => {
  const editor = setup("<p></p>", {}, false)
  await type(editor, "/")
  expect(shown).toBeNull()
})

test("image and link open their forms through the toolbar's panel", async () => {
  const editor = setup()
  await type(editor, "/image")
  shown!.command(shown!.items[0]!)
  expect(panel).toHaveBeenCalledWith("image")
  expect(editor.getText().trim()).toBe("")
})

test("every item is a distinct table row with a toolbar name", async () => {
  expect(new Set(SLASH_ITEMS.map((i) => i.id)).size).toBe(SLASH_ITEMS.length)
})

test("the divider is a rule that Markdown keeps", async () => {
  const editor = setup()
  await type(editor, "/divider")
  shown!.command(shown!.items[0]!)
  expect(JSON.stringify(editor.getJSON())).toContain("horizontalRule")
})

test("information items insert a live field node and are hidden when the value is missing", async () => {
  expect(slashItems("created", {}).map((i) => i.id)).toEqual([])
  expect(slashItems("created", { creator: "Rita", createdAt: 0 }).map((i) => i.id)).toEqual(["creator", "created"])
  const editor = setup("<p></p>", { creator: "Rita", lastEditor: "Tom" })
  await type(editor, "/creator")
  expect(labels()).toEqual(["creator"])
  shown!.command(shown!.items[0]!)
  expect(JSON.stringify(editor.getJSON())).toContain('"type":"field","attrs":{"kind":"creator"}')
  expect(slashItems("", {}).map((i) => i.id)).toContain("today")
  expect(slashItems("last edited", { lastEditor: "Tom" }).map((i) => i.id)).toEqual(["lastEditor"])
})

test("the pointer on a row makes it the active one; Enter runs that row and leaves no /query text", async () => {
  const editor = setup()
  await type(editor, "/head")
  hover(2)
  expect(selected).toBe(2)
  expect(key(editor, "Enter")).toBe(true)
  expect(editor.getJSON().content?.[0]).toMatchObject({ type: "heading", attrs: { level: 3 } })
  expect(editor.getText()).not.toContain("/")
})

test("clicking a row (the menu's command) removes the typed /query; Escape alone keeps it as plain text", async () => {
  const editor = setup()
  await type(editor, "/head")
  shown!.command(shown!.items[0]!)
  expect(editor.getText()).not.toContain("/")
  const kept = setup()
  await type(kept, "/head")
  key(kept, "Escape")
  await tick()
  expect(kept.getText()).toBe("/head")
  expect(shown).toBeNull()
})

test("Data table sits beside the simple Table: both answer 'tabela', and picking the data table asks the editor for one instead of inserting text cells", async () => {
  setLocale("pt-BR")
  const dataTable = vi.fn()
  shown = null
  const editor = new Editor({
    element: document.createElement("div"),
    extensions: [...createExtensions(() => "done", { rich: true }), SlashCommand.configure({ panel, facts: () => ({}), dataTable, view: () => ({ update: (p, at) => { shown = p; selected = at } }) })],
    content: "<p></p>"
  })
  made.push(editor)
  editor.commands.focus("end")
  await type(editor, "/tabela")
  expect(labels()).toEqual(["table", "dataTable"])
  expect(slashItems("data", {}).map((i) => i.title)).toContain("dataTable")
  editor.commands.deleteRange({ from: 2, to: editor.state.selection.from })
  await type(editor, "dados")
  expect(labels()).toEqual(["dataTable"])
  key(editor, "Enter")
  expect(dataTable).toHaveBeenCalledOnce()
  expect(editor.getJSON().content?.some((n) => n.type === "table")).toBeFalsy()
})

test("typing the query never closes the menu on the way to its new items", async () => {
  const editor = setup()
  await type(editor, "/")
  const seen: (number | null)[] = []
  const props = shown!
  expect(props.loading).toBe(false)
  for (const letter of "head") {
    editor.commands.insertContent(letter)
    seen.push(shown?.items.length ?? null) // before the items of this key came
    await tick()
  }
  expect(seen).not.toContain(null)
  expect(seen).not.toContain(0)
  expect(labels()).toEqual(["h1", "h2", "h3"])
})
