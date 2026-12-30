// A document with inline sheet blocks: the sheet draws inline and editable from the reference, read-only without edit access,
// a lost source is the shared card, and removing the block unlinks (a non-owner doc) or trashes the sheet (the owner doc).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap"
import type { ArtifactMeta } from "@zorel/client"
import { createExtensions } from "@zorel/doc-core"
import { createWorkbook } from "@zorel/sheet-core"
import { writeWorkbook } from "@zorel/sheet-core/yjs"
import { afterEach, beforeAll, expect, test, vi } from "vitest"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"

const tableRoom = vi.hoisted(() => ({ room: null as unknown }))
const meta = vi.hoisted(() => ({ current: null as unknown }))
const calls = vi.hoisted(() => ({ trash: vi.fn(async () => ({})), rename: vi.fn(async () => ({})) }))
vi.mock("../../../engine", () => ({
  engine: {
    changes: () => () => {},
    artifacts: { get: vi.fn(async (id: string) => { if (id === "gone") throw new Error("not found"); return meta.current }), trash: calls.trash, rename: calls.rename },
    refs: { resolve: vi.fn(async (refs: { artifact: string }[]) => refs.map((ref) => ({ ref, state: "not_found" }))) }
  }
}))
vi.mock("../../../platform", () => ({ platform: { call: vi.fn(async () => new ArrayBuffer(0)) } }))
vi.mock("./data-table/table-room", () => ({ useTableRoom: () => ({ room: tableRoom.room, writable: true }) }))
import { DocEditor } from "./doc-editor"

beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} })
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(cleanup)
const schema = getSchema(createExtensions(undefined, { rich: true }))
const block = (artifact: string) => ({ type: "dataTable", attrs: { ref: { artifact } } })
const tableMeta = (over: Partial<ArtifactMeta> = {}): ArtifactMeta => ({ ...artifactOf("sheet"), id: "t1", title: "Plano · planilha", parentId: "art1", ...over })

const mount = (content: object[], over: Partial<ArtifactMeta> = {}) => {
  const [[docRoom], [tRoom]] = [testRooms(1), testRooms(1)]
  writeWorkbook(tRoom!.doc, createWorkbook(), "seed")
  tableRoom.room = tRoom
  meta.current = tableMeta(over)
  render(<DocEditor artifact={artifactOf("document")} room={docRoom!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  act(() => void prosemirrorJSONToYXmlFragment(schema, { type: "doc", content }, docRoom!.doc.getXmlFragment("default")))
  return docRoom!
}
const blocks = (room: ReturnType<typeof mount>) => yXmlFragmentToProseMirrorRootNode(room.doc.getXmlFragment("default"), schema).toJSON().content as { type: string }[]

test("the sheet draws inline with its name and Open as page", async () => {
  mount([block("t1"), { type: "paragraph" }])
  expect(await screen.findByDisplayValue("Plano · planilha")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Open as page" })).toBeTruthy()
  expect(await screen.findByRole("grid")).toBeTruthy()
  expect(screen.queryByRole("tablist")).toBeNull() // one tab: no tabs bar, and the document's dock is the only one
})

test("without edit access it is read-only: the name does not rename", async () => {
  mount([block("t1")], { access: "view" })
  const title = (await screen.findByDisplayValue("Plano · planilha")) as HTMLInputElement
  expect(title.readOnly).toBe(true)
})

test("a sheet that cannot be read is the shared card of its state, not an error", async () => {
  mount([block("gone")])
  expect(await screen.findByText("The source was deleted or moved")).toBeTruthy()
  expect(screen.queryByRole("grid")).toBeNull()
})

test("renaming in place goes to the sheet's own title", async () => {
  mount([block("t1")])
  const title = await screen.findByDisplayValue("Plano · planilha")
  fireEvent.change(title, { target: { value: "Clientes" } })
  fireEvent.blur(title)
  await waitFor(() => expect(calls.rename).toHaveBeenCalledWith("t1", "Clientes"))
})

test("the owner document's Delete sheet trashes the sheet and takes the block off; another document only unlinks", async () => {
  const room = mount([block("t1"), { type: "paragraph" }])
  fireEvent.click(await screen.findByRole("button", { name: "Sheet actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Delete sheet" }))
  fireEvent.click(await screen.findByRole("button", { name: "Delete sheet" }))
  await waitFor(() => expect(calls.trash).toHaveBeenCalledWith("t1"))
  await waitFor(() => expect(blocks(room).map((b) => b.type)).toEqual(["paragraph"]))
  cleanup()
  calls.trash.mockClear()
  const other = mount([block("t1"), { type: "paragraph" }], { parentId: "somewhere-else" })
  fireEvent.click(await screen.findByRole("button", { name: "Sheet actions" }))
  fireEvent.click(await screen.findByRole("menuitem", { name: "Remove from this document" }))
  fireEvent.click(await screen.findByRole("button", { name: "Remove from this document" }))
  await waitFor(() => expect(blocks(other).map((b) => b.type)).toEqual(["paragraph"]))
  expect(calls.trash).not.toHaveBeenCalled()
})

test("moving or copying the block keeps its reference: the HTML a drag or a copy carries reads back as the same block", async () => {
  const { Editor } = await import("@tiptap/core")
  const first = new Editor({ extensions: createExtensions(undefined, { rich: true }), content: { type: "doc", content: [block("t1"), { type: "paragraph" }] } })
  const second = new Editor({ extensions: createExtensions(undefined, { rich: true }), content: first.getHTML() })
  expect(second.getJSON().content?.[0]).toEqual({ type: "dataTable", attrs: { ref: { artifact: "t1" } } })
  first.destroy()
  second.destroy()
})
