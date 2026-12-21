import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { ChangePassword } from "./change-password"

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const input = (label: string) => screen.getByLabelText<HTMLInputElement>(label)
const type = (label: string, value: string) => fireEvent.change(input(label), { target: { value } })
const open = () => fireEvent.click(screen.getByRole("button", { name: "Change password" }))
const submit = () => fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Change password" }))

test("settings rates only the new password and sends the existing change request on submit", async () => {
  const post = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ok: true }))
  vi.stubGlobal("fetch", post)
  render(<ChangePassword name="Ana Silva" />)
  open()
  type("Current password", "previous-password")
  const meter = screen.getByRole("meter")
  expect(meter.getAttribute("aria-valuenow")).toBe("0")
  type("New password", "demo12345678")
  expect(meter.getAttribute("aria-valuetext")).toBe("Weak")
  expect(post).not.toHaveBeenCalled()
  expect(input("New password").getAttribute("aria-describedby")?.split(" ")).toContain(screen.getByText("Avoid common passwords").id)

  submit()
  expect(await screen.findByText("Password changed.")).toBeTruthy()
  expect(post).toHaveBeenCalledWith("/api/web/password", expect.objectContaining({
    method: "POST",
    credentials: "same-origin",
    headers: expect.objectContaining({ "x-zorel-csrf": "1" }),
    body: JSON.stringify({ current: "previous-password", next: "demo12345678" })
  }))
  expect(screen.queryByRole("dialog")).toBeNull()
  open()
  expect(input("Current password").value).toBe("")
  expect(input("New password").value).toBe("")
})

test("settings shows the server's rejection on the current password field", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "wrong_password" }, { status: 403 })))
  render(<ChangePassword name="Ana Silva" />)
  open()
  type("Current password", "wrong-password")
  type("New password", "kQ7mP2xW9vLt")
  submit()
  expect(await screen.findByText("Your current password is incorrect.")).toBeTruthy()
  expect(input("New password").value).toBe("kQ7mP2xW9vLt")
})

test("cancelling the dialog clears both passwords", () => {
  render(<ChangePassword name="Ana Silva" />)
  open()
  type("Current password", "previous-password")
  type("New password", "AnaSilva-7391-zq")
  expect(screen.getByRole("meter").getAttribute("aria-valuetext")).toBe("Weak")
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
  expect(screen.queryByRole("dialog")).toBeNull()
  open()
  expect(input("Current password").value).toBe("")
  expect(input("New password").value).toBe("")
})
