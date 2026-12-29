// What the sign-in window says when the server lacks a program it needs.
import { act, cleanup, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { MeetingAccountDialog } from "./meeting-account-dialog"

const wire = vi.hoisted(() => ({ message: (_: Record<string, unknown>) => {} }))
vi.mock("./browser-connection", () => ({
  BrowserConnection: class {
    constructor(_chat: string | null, handlers: { onMessage: typeof wire.message }) {
      wire.message = handlers.onMessage
    }
    send() {}
    close() {}
  }
}))
afterEach(cleanup)

test("only the missing program is named, with the command that installs it", async () => {
  render(<MeetingAccountDialog onClose={() => {}} onSaved={() => {}} />)
  await act(() => new Promise((done) => setTimeout(done, 5))) // the connection opens a tick later
  act(() => wire.message({ t: "meeting_account_error", reason: "desktop_unavailable", missing: "xdotool", command: "apt-get install -y xdotool" }))
  expect(screen.getByRole("alert").textContent).toBe("The Zorel server is missing xdotool to open the login browser. Run this on it and open this window again: sudo apt-get install -y xdotool")
  act(() => wire.message({ t: "meeting_account_error", reason: "desktop_unavailable", missing: "xdotool" }))
  expect(screen.getByRole("alert").textContent).toBe("The Zorel server is missing xdotool to open the login browser.")
})
