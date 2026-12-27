import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { setPlatform } from "../../platform"
import { createWebPlatform } from "../../platform/web"
import { NotifyInvite } from "./notify-invite"

const ASK = "Get a notice on this device when an agent needs you, even with Zorel closed."
const notices = { permission: "default", requestPermission: vi.fn(async () => (notices.permission = "granted")) }

beforeEach(() => {
  localStorage.clear()
  notices.permission = "default"
  vi.stubGlobal("Notification", notices)
  setPlatform(createWebPlatform({ origin: "https://zorel.example" }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test("asks the browser only on a press, and goes once it answered", async () => {
  render(<NotifyInvite />)
  expect(notices.requestPermission).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Allow" }))
  await waitFor(() => expect(screen.queryByText(ASK)).toBeNull())
  expect(notices.requestPermission).toHaveBeenCalledOnce()
})

test("dismissed, it stays away; already answered, it never shows", () => {
  render(<NotifyInvite />)
  fireEvent.click(screen.getAllByRole("button").at(-1)!)
  expect(screen.queryByText(ASK)).toBeNull()
  cleanup()
  render(<NotifyInvite />)
  expect(screen.queryByText(ASK)).toBeNull()
  cleanup()
  localStorage.clear()
  notices.permission = "denied"
  render(<NotifyInvite />)
  expect(screen.queryByText(ASK)).toBeNull()
})
