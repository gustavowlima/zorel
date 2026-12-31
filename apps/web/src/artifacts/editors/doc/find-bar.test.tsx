// Mod+F inside the document opens the find bar; read-only documents search but cannot replace; elsewhere the key is left alone.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment } from "@tiptap/y-tiptap"
import { createExtensions } from "@zorel/doc-core"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { requestFind } from "../../shared/find/find-bus"
import { DocEditor } from "./doc-editor"

beforeEach(() => setLocale("en"))
afterEach(cleanup)
const schema = getSchema(createExtensions(undefined, { rich: true }))
const seed = (doc: import("yjs").Doc) =>
  act(() => void prosemirrorJSONToYXmlFragment(schema, { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a cat and a cat" }] }] }, doc.getXmlFragment("default")))
const mount = (readOnly: boolean) => {
  const [room] = testRooms(1)
  render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={readOnly} onSelection={vi.fn()} onMenu={vi.fn()} />)
  seed(room!.doc)
  return screen.getByRole("textbox")
}

test("Ctrl+F in the text opens the bar without the browser's find, then counts and highlights", async () => {
  const text = mount(false)
  await waitFor(() => expect(text.textContent).toContain("cat"))
  expect(fireEvent.keyDown(text, { key: "f", ctrlKey: true })).toBe(false)
  const field = await screen.findByLabelText("Find in this artifact")
  fireEvent.change(field, { target: { value: "cat" } })
  expect(await screen.findByText("1 of 2")).toBeTruthy()
  expect(text.querySelectorAll(".doc-find-hit")).toHaveLength(2)
  fireEvent.keyDown(field, { key: "Enter" })
  expect(await screen.findByText("2 of 2")).toBeTruthy()
  fireEvent.keyDown(field, { key: "Escape" })
  expect(screen.queryByRole("search")).toBeNull()
  expect(text.querySelectorAll(".doc-find-hit")).toHaveLength(0)
})

test("the header's search button opens it too", async () => {
  mount(false)
  act(requestFind)
  expect(await screen.findByLabelText("Find in this artifact")).toBeTruthy()
})

test("read-only: it searches but offers no replace", async () => {
  const text = mount(true)
  fireEvent.keyDown(text, { key: "f", ctrlKey: true })
  await screen.findByLabelText("Find in this artifact")
  expect(screen.queryByLabelText("Show replace")).toBeNull()
})

test("outside the editor Ctrl+F is not ours", () => {
  mount(false)
  const other = document.body.appendChild(document.createElement("input"))
  expect(fireEvent.keyDown(other, { key: "f", ctrlKey: true })).toBe(true)
  expect(screen.queryByRole("search")).toBeNull()
})
