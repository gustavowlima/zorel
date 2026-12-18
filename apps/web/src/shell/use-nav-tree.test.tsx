import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, expect, test, vi } from "vitest"

afterEach(cleanup)
import { resolveStop, type TreeItem, useNavTree } from "./use-nav-tree"

test("the Tab stop is where focus was, else the open row, else the first", () => {
  expect(resolveStop(["a", "b", "c"], "b", "c")).toBe("b")
  expect(resolveStop(["a", "b", "c"], "x", "c")).toBe("c")
  expect(resolveStop(["a", "b", "c"], undefined, undefined)).toBe("a")
  expect(resolveStop([], undefined, undefined)).toBeUndefined()
})

function Tree({ onReorder, onMenu }: { onReorder?: (id: string, down: boolean) => void; onMenu?: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const items: TreeItem[] = [
    { id: "projects", label: "Projects", folder: { open } },
    ...(open ? [{ id: "atlas", label: "Atlas", parent: "projects" }] : []),
    { id: "chats", label: "Chats", folder: { open: true } },
    { id: "plan", label: "Plan", parent: "chats" }
  ]
  const nav = useNavTree({ items, current: "plan", onFold: (_, o) => setOpen(o), onReorder, onMenu })
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (tree) comes from the `nav.tree` spread, which the rule cannot see.
    <div {...nav.tree} aria-label="lists">
      {items.map((i) => (
        // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `nav.row` spread, which the rule cannot see.
        <div key={i.id} {...nav.row(i.id)} aria-expanded={i.folder?.open}>
          {i.label}
        </div>
      ))}
    </div>
  )
}

const row = (name: string) => screen.getByRole("treeitem", { name })

test("the open row is the only Tab stop, and the arrows, Home and End move focus", () => {
  render(<Tree />)
  expect(row("Plan").tabIndex).toBe(0)
  expect(row("Projects").tabIndex).toBe(-1)
  row("Plan").focus()
  fireEvent.keyDown(row("Plan"), { key: "ArrowUp" })
  expect(document.activeElement).toBe(row("Chats"))
  fireEvent.keyDown(row("Chats"), { key: "Home" })
  expect(document.activeElement).toBe(row("Projects"))
  fireEvent.keyDown(row("Projects"), { key: "End" })
  expect(document.activeElement).toBe(row("Plan"))
})

test("Right opens a folder and steps into it, Left steps out of a row and closes a folder", () => {
  render(<Tree />)
  row("Projects").focus()
  fireEvent.keyDown(row("Projects"), { key: "ArrowRight" })
  expect(screen.getByText("Atlas")).toBeTruthy()
  fireEvent.keyDown(row("Projects"), { key: "ArrowRight" })
  expect(document.activeElement).toBe(row("Atlas"))
  fireEvent.keyDown(row("Atlas"), { key: "ArrowLeft" })
  expect(document.activeElement).toBe(row("Projects"))
  fireEvent.keyDown(row("Projects"), { key: "ArrowLeft" })
  expect(screen.queryByText("Atlas")).toBeNull()
})

test("typing jumps to the label that starts with it", () => {
  render(<Tree />)
  row("Projects").focus()
  fireEvent.keyDown(row("Projects"), { key: "p" })
  expect(document.activeElement).toBe(row("Plan"))
})

test("Alt and an arrow reorder, and the Menu key and Shift+F10 open the row's menu", () => {
  const onReorder = vi.fn()
  const onMenu = vi.fn()
  render(<Tree onReorder={onReorder} onMenu={onMenu} />)
  row("Plan").focus()
  fireEvent.keyDown(row("Plan"), { key: "ArrowDown", altKey: true })
  expect(onReorder).toHaveBeenCalledWith("plan", true)
  fireEvent.keyDown(row("Plan"), { key: "ContextMenu" })
  fireEvent.keyDown(row("Plan"), { key: "F10", shiftKey: true })
  expect(onMenu).toHaveBeenCalledTimes(2)
})

test("Enter on a row clicks it", () => {
  render(<Tree />)
  const clicked = vi.fn()
  row("Plan").addEventListener("click", clicked)
  row("Plan").focus()
  fireEvent.keyDown(row("Plan"), { key: "Enter" })
  expect(clicked).toHaveBeenCalled()
})
