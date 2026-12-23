import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"

const answers = vi.hoisted(() => ({ supports: true, verify: vi.fn(), paired: vi.fn(), team: { me: { id: "ana", role: "owner" }, name: null, members: [], invitations: [] }, devices: { devices: [{ id: "d1", personId: "ana", name: "Laptop", kind: "computer", createdAt: 1_700_000_000_000 }] } }))

vi.mock("../../../engine", () => ({ engine: { settingsB: { team: () => Promise.resolve(answers.team), devices: () => Promise.resolve(answers.devices), phonePairing: vi.fn(), verifyPairing: (p: string) => answers.verify(p), pairWithPassword: (p: string, n: string | null) => answers.paired(p, n) }, changes: () => () => {} } }))
vi.mock("../../../platform", () => ({ platform: { supports: () => answers.supports, call: vi.fn() } }))
vi.mock("./shell", () => ({ shell: { teamDevice: () => Promise.resolve("d1"), engineOrigin: () => Promise.resolve("http://team.test"), teamPairing: vi.fn(() => Promise.resolve({ code: "ABC", link: null, web: null })) } }))

import Devices from "./devices"

afterEach(cleanup)

test("Devices: connecting a smartphone is the main action, a computer's code is the other", async () => {
  render(<Devices />)
  const phone = await screen.findByTestId("device-phone")
  expect(phone.textContent).toContain("Connect smartphone")
  expect((await screen.findByTestId("device-another")).textContent).toContain("Connect another computer")
  fireEvent.click(phone)
  expect(await screen.findByRole("dialog")).toBeTruthy() // the phone's QR dialog (Settings › Phone), here on the team's Devices page
})

test("Devices in a browser: the password is asked again before a device is added, and a wrong one is said", async () => {
  answers.supports = false
  try {
    answers.verify.mockRejectedValueOnce({ body: { error: "wrong_password" }, status: 403 }).mockResolvedValueOnce({ ok: true })
    render(<Devices />)
    const phone = await screen.findByTestId("device-phone")
    expect((phone as HTMLButtonElement).disabled).toBe(false) // no device key needed: the password stands in
    fireEvent.click(phone)
    const field = await screen.findByLabelText("Password")
    fireEvent.change(field, { target: { value: "wrong" } })
    fireEvent.click(await screen.findByTestId("pair-password-go"))
    expect(await screen.findByRole("alert")).toBeTruthy()
    fireEvent.change(field, { target: { value: "right" } })
    fireEvent.click(await screen.findByTestId("pair-password-go"))
    await waitFor(() => expect(answers.verify).toHaveBeenCalledWith("right"))
    await waitFor(() => expect(screen.queryByTestId("pair-password-go")).toBeNull()) // the gate closed…
    expect(await screen.findByRole("dialog")).toBeTruthy() // …and the phone's dialog took its place
  } finally {
    answers.supports = true
  }
})
