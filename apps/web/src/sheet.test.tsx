// On a phone menus and selects are sheets (packages/ui/src/components/sheet.tsx).
import { Button, Menu, Select } from "@zorel/ui"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

beforeEach(() => vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 760px)", addEventListener() {}, removeEventListener() {} })))
afterEach(() => (cleanup(), vi.unstubAllGlobals()))

const sheet = () => document.querySelector(".zr-sheet")

it("opens a menu as a sheet, runs the row and closes", async () => {
  const onAction = vi.fn()
  render(<Menu trigger={<Button>Open</Button>} items={[{ id: "rename", label: "Rename" }]} onAction={onAction} />)
  fireEvent.click(screen.getByRole("button", { name: "Open" }))
  expect(sheet()?.contains(screen.getByRole("menu"))).toBe(true)
  fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }))
  expect(onAction).toHaveBeenCalledWith("rename")
  await waitFor(() => expect(sheet()).toBeNull())
})

it("opens a select as a sheet with its options", async () => {
  const onChange = vi.fn()
  render(<Select label="Font" value="a" onChange={onChange} options={[{ id: "a", label: "Alpha" }, { id: "b", label: "Beta" }]} />)
  fireEvent.click(screen.getByRole("button", { name: /Alpha/ }))
  expect(sheet()?.contains(screen.getByRole("listbox"))).toBe(true)
  fireEvent.click(screen.getByRole("option", { name: "Beta" }))
  expect(onChange).toHaveBeenCalledWith("b")
  await waitFor(() => expect(sheet()).toBeNull())
})
