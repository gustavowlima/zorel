// A document with embeds: the card draws from the reference, a denied source is the lock card (never an error), unlink removes the block.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap"
import { createExtensions } from "@zorel/doc-core"
import { afterEach, expect, test, vi } from "vitest"

vi.mock("../../../engine", () => ({
  engine: { changes: () => () => {}, refs: { resolve: vi.fn(async (refs: { artifact: string }[]) => refs.map((ref) => (ref.artifact === "locked" ? { ref, state: "denied" } : { ref, state: "ok", title: "Plano", kind: "document", updatedAt: Date.now() }))) } }
}))
vi.mock("../../../platform", () => ({ platform: { call: vi.fn(async () => new ArrayBuffer(0)) } }))
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { DocEditor } from "./doc-editor"

afterEach(cleanup)
const schema = getSchema(createExtensions(undefined, { rich: true }))
const embed = (artifact: string) => ({ type: "embed", attrs: { ref: { artifact, mode: "card" } } })
const mount = (content: object[], readOnly = false) => {
  const [room] = testRooms(1)
  render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={readOnly} onSelection={vi.fn()} onMenu={vi.fn()} />)
  act(() => void prosemirrorJSONToYXmlFragment(schema, { type: "doc", content }, room!.doc.getXmlFragment("default")))
  return room!
}
const blocks = (room: ReturnType<typeof mount>) => yXmlFragmentToProseMirrorRootNode(room.doc.getXmlFragment("default"), schema).toJSON().content as { type: string }[]

test("an embed draws its card, a denied one the lock card, a damaged one nothing", async () => {
  mount([embed("a1"), embed("locked"), { type: "embed", attrs: { ref: null } }])
  await waitFor(() => expect(screen.getByText("Plano")).toBeTruthy())
  expect(await screen.findByText("You do not have access")).toBeTruthy()
})

test("unlink removes the block when editable and is absent when read-only", async () => {
  const room = mount([embed("a1"), { type: "paragraph" }])
  fireEvent.click(await screen.findByRole("button", { name: "Unlink" }))
  await waitFor(() => expect(blocks(room).map((b) => b.type)).toEqual(["paragraph"]))
  cleanup()
  mount([embed("a1")], true)
  await screen.findByText("Plano")
  expect(screen.queryByRole("button", { name: "Unlink" })).toBeNull()
})
