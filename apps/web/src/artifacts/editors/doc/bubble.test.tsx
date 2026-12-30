// The floating bar over a selection, against a bare Tiptap editor in the page (floating-ui needs a real element).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { Editor } from "@tiptap/core"
import { createExtensions } from "@zorel/doc-core"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { SelectionBubble } from "./bubble"
import { counts, moreEntries } from "./more-menu"
import { DocEditor, WIDE_KEY } from "./doc-editor"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"

const made: Editor[] = []
const setup = (html = "<p>hello brave world</p>") => {
  const element = document.createElement("div")
  document.body.append(element)
  const editor = new Editor({ element, extensions: createExtensions(() => "done", { rich: true }), content: html })
  made.push(editor)
  return editor
}
const handlers = () => ({ onWide: vi.fn(), onPanel: vi.fn(), onAsk: vi.fn(), chatOpen: false })
/** The plugin takes the bar out of the page while it is hidden. */
const shown = () => document.querySelector(".doc-bubble") !== null
// jsdom has no layout: the selection's rectangles are empty.
Range.prototype.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect(10, 10, 40, 16)
const select = async (editor: Editor, from: number, to: number) => {
  act(() => void editor.commands.setTextSelection({ from, to }))
  await new Promise((resolve) => setTimeout(resolve, 200))
}

beforeEach(() => setLocale("en"))
afterEach(() => {
  cleanup()
  for (const e of made.splice(0)) e.destroy()
  localStorage.clear()
})

test("the bar shows over a selection and hides when it collapses or the editor is read-only", async () => {
  const editor = setup()
  editor.commands.focus()
  render(<SelectionBubble editor={editor} facts={() => ({})} wide={false} {...handlers()} />)
  await select(editor, 1, 6)
  await waitFor(() => expect(shown()).toBe(true))
  await select(editor, 3, 3)
  await waitFor(() => expect(shown()).toBe(false))
  act(() => editor.setEditable(false))
  await select(editor, 1, 6)
  expect(shown()).toBe(false)
})

test("each mark button runs its command and shows its active state", async () => {
  const editor = setup()
  editor.commands.focus()
  render(<SelectionBubble editor={editor} facts={() => ({})} wide={false} {...handlers()} />)
  await select(editor, 1, 6)
  const bar = await screen.findByRole("toolbar", { name: "Selection tools" })
  const bold = within(bar).getByRole("button", { name: "Bold" })
  expect(bold.getAttribute("aria-pressed")).toBe("false")
  fireEvent.click(bold)
  expect(editor.isActive("bold")).toBe(true)
  await waitFor(() => expect(within(bar).getByRole("button", { name: "Bold" }).getAttribute("aria-pressed")).toBe("true"))
  fireEvent.click(within(bar).getByRole("button", { name: "Strikethrough" }))
  expect(editor.isActive("strike")).toBe(true)
})

test("ask the agent and link are in the bar; the block type shows what the caret is in", async () => {
  const editor = setup("<h2>Title</h2>")
  editor.commands.focus()
  const h = handlers()
  render(<SelectionBubble editor={editor} facts={() => ({})} wide={false} {...h} />)
  await select(editor, 1, 4)
  const bar = await screen.findByRole("toolbar", { name: "Selection tools" })
  fireEvent.click(within(bar).getByRole("button", { name: "Ask the agent" }))
  expect(h.onAsk).toHaveBeenCalled()
  fireEvent.click(within(bar).getByRole("button", { name: "Link" }))
  expect(h.onPanel).toHaveBeenCalledWith("link")
  await waitFor(() => expect(within(bar).getByRole("button", { name: "Block type" }).textContent).toContain("Heading 2"))
})

test("the … menu shows live counts, runs its commands and flips the width label", async () => {
  const editor = setup()
  editor.commands.focus()
  const h = handlers()
  const { rerender } = render(<SelectionBubble editor={editor} facts={() => ({ updatedAt: 0 })} wide={false} {...h} />)
  await select(editor, 1, 12)
  fireEvent.click(await screen.findByRole("button", { name: "More options" }))
  const menu = await screen.findByRole("menu", { name: "More options" })
  expect(within(menu).getByText(/2 words · 11 characters \(Selection\)/)).toBeTruthy()
  expect(within(menu).getByRole("menuitem", { name: "Last updated date" })).toBeTruthy()
  fireEvent.click(within(menu).getByRole("menuitem", { name: "Bulleted list" }))
  expect(editor.isActive("bulletList")).toBe(true)
  fireEvent.click(await screen.findByRole("button", { name: "More options" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Widen the page" }))
  expect(h.onWide).toHaveBeenCalled()
  rerender(<SelectionBubble editor={editor} facts={() => ({})} wide {...h} />)
  fireEvent.click(await screen.findByRole("button", { name: "More options" }))
  expect(await screen.findByRole("menuitem", { name: "Narrow the page" })).toBeTruthy()
  expect(screen.queryByRole("menuitem", { name: "Last updated date" })).toBeNull() // hidden without a value
})

test("counts: the whole document when nothing is selected, words and characters", () => {
  expect(counts("")).toEqual({ words: 0, chars: 0 })
  expect(counts("one  two\nthree")).toEqual({ words: 3, chars: 14 })
  const editor = setup("<p>a b</p><p>c</p>")
  expect(moreEntries(editor, {}, false)[0]).toMatchObject({ type: "section", label: expect.stringContaining("3 words") })
})

test("the page width is remembered and applied to the editor", () => {
  localStorage.setItem(WIDE_KEY, "1")
  const [room] = testRooms(1)
  const { container } = render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  expect(container.querySelector(".doc-editor")!.hasAttribute("data-wide")).toBe(true)
})

test("text colour and highlight: the picker applies a palette colour or a typed hex, never an invalid one, and lists the colours used and recents", async () => {
  const editor = setup("<p>hello brave world</p>")
  editor.commands.focus()
  render(<SelectionBubble editor={editor} facts={() => ({})} wide={false} {...handlers()} />)
  await select(editor, 1, 6)
  const bar = await screen.findByRole("toolbar", { name: "Selection tools" })
  fireEvent.click(within(bar).getByRole("button", { name: "Text color" }))
  fireEvent.click(await screen.findByRole("radio", { name: "Blue" }))
  const blue = String(editor.getAttributes("textStyle").color)
  expect(blue).toMatch(/^#[0-9a-f]{6}$/)
  await new Promise((resolve) => setTimeout(resolve, 300)) // the picker ignores a press right after it closed
  fireEvent.click(within(bar).getByRole("button", { name: "Highlight" }))
  fireEvent.click(await screen.findByRole("radio", { name: "Custom color" }))
  const hex = await screen.findByRole("textbox", { name: "Hex color" })
  fireEvent.change(hex, { target: { value: "#zz" } })
  fireEvent.keyDown(hex, { key: "Enter" })
  expect(editor.getAttributes("textStyle").backgroundColor ?? null).toBeNull()
  fireEvent.change(hex, { target: { value: "#FFE680" } })
  fireEvent.keyDown(hex, { key: "Enter" })
  expect(editor.getAttributes("textStyle").backgroundColor).toBe("#ffe680")
  expect(localStorage.getItem("zorel.colors.recent.doc")).toContain("#ffe680")
  expect(within(await screen.findByRole("radiogroup", { name: "In this document" })).getByRole("radio", { name: "#ffe680" })).toBeTruthy()
  expect(editor.getHTML()).toContain("background-color: rgb(255, 230, 128)")
})
