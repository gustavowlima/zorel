import type { Editor, EditorOptions } from "@pierre/diffs/edit"
import { act, cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

// The real editor, kept in hand: the tests edit and select through its own API.
const made = vi.hoisted(() => ({ last: undefined as unknown }))
vi.mock("@pierre/diffs/edit", async (original) => {
  const real = await original<typeof import("@pierre/diffs/edit")>()
  return { ...real, Editor: class extends real.Editor { constructor(type: never, options: EditorOptions<never, undefined, undefined>, key?: string) { super(type, options as never, key); made.last = this } } }
})

import CodeEditor, { type EditorMemory } from "./code-editor"
import { editable, fakeEditorLayout } from "./code-editor-test"

beforeEach(() => fakeEditorLayout())
afterEach(cleanup)

const editor = () => made.last as Editor<"file">
const newMemory = (id: string): EditorMemory => ({ id, texts: new Map() })
const insert = (line: number, character: number, newText: string) =>
  act(async () => editor().applyEdits([{ range: { start: { line, character }, end: { line, character } }, newText }], true))

async function show(value: string, over: Partial<React.ComponentProps<typeof CodeEditor>> = {}) {
  const onChange = vi.fn()
  const props = { path: "a.ts", onChange, wrap: false, memory: newMemory(crypto.randomUUID()), reveal: null, onRevealed: () => {}, ...over }
  const { rerender, unmount } = render(<CodeEditor value={value} {...props} />)
  await editable("a.ts")
  return { onChange, unmount, set: (next: string) => act(async () => rerender(<CodeEditor value={next} {...props} />)) }
}

test("a file with Windows line endings keeps them, and only an edit reports a text", async () => {
  const { onChange, set } = await show("one\r\ntwo")
  expect(onChange).not.toHaveBeenCalled()
  await insert(1, 3, "!")
  expect(onChange).toHaveBeenLastCalledWith("one\r\ntwo!")
  await set("one\r\ntwo!")
  await act(async () => editor().undo())
  expect(onChange).toHaveBeenLastCalledWith("one\r\ntwo")
})

test("a text read again from the disk replaces the old one without counting as an edit", async () => {
  const { onChange, set } = await show("one\ntwo")
  await set("zero\none\ntwo")
  await waitFor(() => expect(editor().getText()).toBe("zero\none\ntwo"))
  expect(onChange).not.toHaveBeenCalled()
})

test("coming back to a tab keeps what can be undone, unless the file changed meanwhile", async () => {
  const memory = newMemory("tabs")
  const first = await show("one", { memory })
  await insert(0, 3, "!")
  expect(first.onChange).toHaveBeenLastCalledWith("one!")
  await first.set("one!")
  first.unmount()
  const again = await show("one!", { memory })
  await act(async () => editor().undo())
  expect(again.onChange).toHaveBeenLastCalledWith("one")
  again.unmount()
  await show("changed on disk", { memory })
  expect(editor().getText()).toBe("changed on disk")
})

test("a match from Find is selected", async () => {
  const onRevealed = vi.fn()
  await show("one\ntwo três four", { reveal: { line: 2, start: 10, end: 14 }, onRevealed }) // UTF-8 columns: ê takes two
  await waitFor(() => expect(onRevealed).toHaveBeenCalled())
  expect(editor().getViewState().selections?.[0]).toMatchObject({ start: { line: 1, character: 9 }, end: { line: 1, character: 13 } })
})
