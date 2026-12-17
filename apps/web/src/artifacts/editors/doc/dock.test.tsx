// The dock: it renders the main tools from the history and insert tables, history follows the editor, the tools run the shared commands.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { DocEditor } from "./doc-editor"
import { history, insert } from "./dock"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"

afterEach(cleanup)
const mount = (onAsk = vi.fn()) => {
  const [room] = testRooms(1)
  render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} onAsk={onAsk} />)
  return onAsk
}
const button = (name: RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement

test("the tool tables list history, then the inserts in order", () => {
  expect(history.map((t) => t.id)).toEqual(["undo", "redo"])
  expect(insert.map((t) => t.id)).toEqual(["table", "image", "tasks", "bullets"])
})

test("the dock has the tools in order and asks the agent", () => {
  const onAsk = mount()
  const bar = screen.getByRole("toolbar", { name: /document tools|ferramentas do documento/i })
  const names = [...bar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))
  expect(names[0]).toMatch(/undo|voltar/i)
  expect(names[1]).toMatch(/redo|avançar/i)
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

test("a table goes in with the table tool; undo then becomes available", async () => {
  mount()
  expect(button(/^undo$|^voltar$/i).disabled).toBe(true)
  fireEvent.click(button(/^table$|^tabela$/i))
  await waitFor(() => expect(document.querySelectorAll("th")).toHaveLength(3))
  await waitFor(() => expect(button(/^undo$|^voltar$/i).disabled).toBe(false))
  await act(async () => void fireEvent.click(button(/^undo$|^voltar$/i)))
  await waitFor(() => expect(document.querySelectorAll("th")).toHaveLength(0))
})

test("the checklist tool toggles and shows pressed", async () => {
  mount()
  const tasks = button(/task list|lista de tarefas|checklist/i)
  fireEvent.click(tasks)
  await waitFor(() => expect(tasks.getAttribute("aria-pressed")).toBe("true"))
})
