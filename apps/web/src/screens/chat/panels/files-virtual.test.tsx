// A project with 500 files: the tree mounts only the rows in view, keyed by path, and stays a tree for assistive tech.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { fakeViewport } from "../../../components/virtual-test-layout"

const panels = vi.hoisted(() => ({ files: vi.fn(), readFile: vi.fn(), writeFile: vi.fn(), refusalOf: () => undefined }))
vi.mock("../../../engine", () => ({ engine: { panels, changes: () => () => {} } }))

import { FilesTab } from "./files"

beforeEach(() => fakeViewport())
afterEach(cleanup)

test("500 files mount only the tree rows in view", async () => {
  panels.files.mockResolvedValue(Array.from({ length: 500 }, (_, i) => ({ path: `file-${String(i).padStart(3, "0")}.ts`, status: null })))
  const { container } = render(<FilesTab chatId="c1" projectId="p1" folder="/p" local version={0} turns={[]} onAddToChat={() => {}} onShowChanges={() => {}} />)
  const tree = await screen.findByRole("tree")
  const items = within(tree).getAllByRole("treeitem")
  expect(items.length).toBeGreaterThan(0)
  expect(items.length).toBeLessThan(60)
  expect(container.querySelector('[data-key="file-000.ts"]')).toBeTruthy()
  expect(screen.queryByText("file-499.ts")).toBeNull()
})

test("Mod+S in the editor saves the file and the browser's own save never opens", async () => {
  panels.files.mockResolvedValue([{ path: "a.ts", status: null }])
  panels.readFile.mockResolvedValue({ contents: "one" })
  panels.writeFile.mockResolvedValue(undefined)
  render(<FilesTab chatId="c1" projectId="p1" folder="/p" local version={0} turns={[]} onAddToChat={() => {}} onShowChanges={() => {}} />)
  fireEvent.click(await screen.findByRole("treeitem", { name: /a\.ts/ }))
  const editor = await screen.findByRole("textbox", { name: "a.ts" })
  fireEvent.change(editor, { target: { value: "two" } })
  const event = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true })
  editor.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  await waitFor(() => expect(panels.writeFile).toHaveBeenCalledWith("c1", "a.ts", "two"))
})
