// The dock: its tools in order, the insert menu, and undo and redo in the header.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { DocEditor } from "./doc-editor"
import { HistoryButtons } from "../../shared/history"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"

afterEach(cleanup)
const mount = (onAsk = vi.fn()) => {
  const [room] = testRooms(1)
  render(<><HistoryButtons /><DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} onAsk={onAsk} /></>)
  return onAsk
}
const button = (name: RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement

test("the dock has the tools in order and asks the agent", () => {
  const onAsk = mount()
  const bar = screen.getByRole("toolbar", { name: "Document tools" })
  const names = [...bar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))
  expect(names.slice(1)).toEqual(["Insert", "Text color", "Highlight", "More options", "Ask the agent"]) // the block type is first
  expect(names.at(-1)).toMatch(/ask the agent|pedir ao agente/i)
  fireEvent.click(button(/ask the agent|pedir ao agente/i))
  // Nothing selected: the button toggles the Conversa panel (the shell decides open or close).
  expect(onAsk).toHaveBeenCalledWith("toggle")
})

test("the ask button shows pressed while the Conversa panel is open", () => {
  const [room] = testRooms(1)
  render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} onAsk={vi.fn()} chatOpen />)
  expect(button(/ask the agent|pedir ao agente/i).getAttribute("aria-pressed")).toBe("true")
})

test("the insert menu holds what the / menu inserts, not the block types; the header undoes it", async () => {
  mount()
  expect(button(/^undo$/i).disabled).toBe(true)
  fireEvent.click(button(/^insert$/i))
  const rows = (await screen.findAllByRole("menuitem")).map((row) => row.textContent)
  for (const name of ["Table", "Sheet", "Image"]) expect(rows).toContain(name)
  for (const name of ["Quote", "Code block"]) expect(rows).not.toContain(name)
  fireEvent.click(screen.getByRole("menuitem", { name: "Table" }))
  await waitFor(() => expect(document.querySelectorAll("th")).toHaveLength(3))
  await waitFor(() => expect(button(/^undo$/i).disabled).toBe(false))
  await act(async () => void fireEvent.click(button(/^undo$/i)))
  await waitFor(() => expect(document.querySelectorAll("th")).toHaveLength(0))
})
