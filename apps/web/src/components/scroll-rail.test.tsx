import { fireEvent, render, screen } from "@testing-library/react"
import { expect, test, vi } from "vitest"
import { ScrollRail } from "@zorel/ui"

const items = [{ id: "a", title: "First question", preview: "Its answer" }, { id: "b", title: "Second question" }, { id: "c", title: "Third question" }]

test("a rail has a tick per landmark, the read one marked, and a tick jumps to its landmark", () => {
  const onSelect = vi.fn()
  render(<ScrollRail items={items} activeId="b" onSelect={onSelect} label="Jump" />)
  expect(screen.getAllByRole("button")).toHaveLength(3)
  expect(screen.getByRole("button", { name: "Second question" }).getAttribute("aria-current")).toBe("location")
  expect(screen.getByRole("button", { name: "First question" }).getAttribute("aria-current")).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Third question" }))
  expect(onSelect).toHaveBeenCalledWith("c")
  expect(screen.queryByText("Its answer")).toBeNull() // the card exists only while a tick is pointed at
  fireEvent.pointerEnter(screen.getByRole("button", { name: "First question" }).closest("li")!)
  expect(screen.getByText("Its answer")).toBeTruthy()
  fireEvent.pointerLeave(screen.getByRole("button", { name: "First question" }).closest("li")!)
  expect(screen.queryByText("Its answer")).toBeNull()
})

test("a thread with one landmark draws no rail", () => {
  const { container } = render(<ScrollRail items={items.slice(0, 1)} activeId="a" onSelect={() => {}} label="Jump" />)
  expect(container.firstChild).toBeNull()
})
