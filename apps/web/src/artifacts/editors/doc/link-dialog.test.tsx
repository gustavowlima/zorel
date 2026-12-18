// The link dialog: text and address together, "/" picks a page or section, an unsafe address cannot be saved.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Editor } from "@tiptap/core"
import { createExtensions } from "@zorel/doc-core"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { LinkDialog } from "./link-dialog"
import type { LinkTarget } from "./link-picker"

const made: Editor[] = []
const setup = () => {
  const element = document.createElement("div")
  document.body.append(element)
  const editor = new Editor({ element, extensions: createExtensions(() => "done", { rich: true }), content: "<p>hello brave world</p>" })
  made.push(editor)
  act(() => void editor.commands.setTextSelection({ from: 7, to: 12 })) // "brave"
  return editor
}
const targets = (): LinkTarget[] => [{ key: "p:1", kind: "page", text: "Plan", href: "zorel://artifact/a#page=1" }, { key: "h:2", kind: "heading", text: "Goals", where: "Plan", href: "zorel://artifact/a#page=1&block=2" }]
const url = () => screen.getByPlaceholderText("Paste a link or type / for a title") as HTMLInputElement

beforeEach(() => setLocale("en"))
afterEach(() => {
  cleanup()
  for (const e of made.splice(0)) e.destroy()
})

test("shows the selected text, saves it as a link with the typed address", () => {
  const editor = setup()
  const onClose = vi.fn()
  render(<LinkDialog editor={editor} targets={targets} onClose={onClose} />)
  expect((screen.getByLabelText("Text") as HTMLInputElement).value).toBe("brave")
  expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true)
  fireEvent.change(url(), { target: { value: "https://example.com" } })
  fireEvent.click(screen.getByRole("button", { name: "Save" }))
  expect(editor.getHTML()).toMatch(/<a [^>]*href="https:\/\/example.com"[^>]*>brave<\/a>/)
  expect(editor.getText()).toBe("hello brave world")
  expect(onClose).toHaveBeenCalled()
})

test("a javascript address cannot be saved", () => {
  render(<LinkDialog editor={setup()} targets={targets} onClose={() => {}} />)
  fireEvent.change(url(), { target: { value: "java\nscript:alert(1)" } })
  expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", true)
})

test("/ lists the pages and sections and picking one fills the address", () => {
  render(<LinkDialog editor={setup()} targets={targets} onClose={() => {}} />)
  fireEvent.change(url(), { target: { value: "/goal" } })
  expect(screen.queryByText("Plan", { selector: "span" })).not.toBeNull()
  fireEvent.keyDown(url(), { key: "Enter" })
  expect(url().value).toBe("zorel://artifact/a#page=1&block=2")
})
