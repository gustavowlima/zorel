// A project with 500 files: the tree mounts only the rows in view, keyed by path, and stays a tree for assistive tech.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const panels = vi.hoisted(() => ({ files: vi.fn(), readFile: vi.fn(), writeFile: vi.fn(), find: vi.fn(), refusalOf: () => undefined }))
vi.mock("../../../engine", () => ({ engine: { panels, changes: () => () => {} } }))

import { editable, fakeEditorLayout } from "./code-editor-test"
import { FilesTab } from "./files"

beforeEach(() => fakeEditorLayout())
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
  const editor = await editable("a.ts")
  editor.focus()
  const event = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true, composed: true })
  editor.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  await waitFor(() => expect(panels.writeFile).toHaveBeenCalledWith("c1", "a.ts", "one"))
})

test("one search finds the file by name and the code inside, and Escape brings the tree back", async () => {
  panels.files.mockResolvedValue([{ path: "src/order.ts", status: null }, { path: "src/cart.ts", status: null }])
  panels.find.mockResolvedValue({ files: [{ path: "src/cart.ts", lines: [{ line: 3, offset: 0, preview: "sum(order)", ranges: [{ start: 4, end: 9 }] }] }], matches: 1, truncated: false })
  render(<FilesTab chatId="c1" projectId="p1" folder="/p" local version={0} turns={[]} onAddToChat={() => {}} onShowChanges={() => {}} />)
  await screen.findByRole("tree")
  const field = screen.getByRole("searchbox", { name: "Search files and code" })
  fireEvent.change(field, { target: { value: "order" } })
  expect(within(screen.getByRole("region", { name: "Files" })).getByRole("button", { name: /order\.ts/ })).toBeTruthy()
  const code = within(screen.getByRole("region", { name: "In the code" }))
  expect(await code.findByRole("button", { name: /3\s*sum\(order\)/ })).toBeTruthy()
  fireEvent.keyDown(field, { key: "ArrowDown" })
  expect(document.activeElement?.textContent).toContain("order.ts")
  fireEvent.keyDown(document.activeElement as Element, { key: "ArrowUp" })
  expect(document.activeElement).toBe(field)
  fireEvent.keyDown(field, { key: "Escape" })
  expect(await screen.findByRole("tree")).toBeTruthy()
})
