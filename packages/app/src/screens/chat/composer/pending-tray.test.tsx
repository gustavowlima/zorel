import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { PendingTray, step } from "./pending-tray"

afterEach(cleanup)

test("the tray stops at its ends", () => {
  expect(step(0, -1, 3)).toBe(0)
  expect(step(1, 1, 3)).toBe(2)
  expect(step(2, 1, 3)).toBe(2)
  expect(step(0, 1, 0)).toBe(0)
})

const decisions = [
  { id: "d1", agentName: "Ana", title: "Run a command", canAlways: true },
  { id: "d2", agentName: "Bia", title: "Edit files", canAlways: false }
]

test("it shows one decision at a time, steps between them and reports the choice", () => {
  const decide = vi.fn()
  render(<PendingTray decisions={decisions} onDecide={decide} onSeeWhere={() => {}} />)
  expect(screen.getByText("Ana asks for your approval")).toBeTruthy()
  expect(screen.getByText("1 of 2")).toBeTruthy()
  expect((screen.getByRole("button", { name: "Previous request" }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole("button", { name: "Always allow" }))
  expect(decide).toHaveBeenCalledWith("d1", "always")
  fireEvent.click(screen.getByRole("button", { name: "Next request" }))
  expect(screen.getByText("Bia asks for your approval")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Always allow" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Approve" }))
  expect(decide).toHaveBeenLastCalledWith("d2", "approved")
})

test("with no decisions there is no tray", () => {
  const { container } = render(<PendingTray decisions={[]} onDecide={() => {}} />)
  expect(container.firstChild).toBeNull()
})
