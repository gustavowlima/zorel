import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const fake = vi.hoisted(() => ({ list: vi.fn(), create: vi.fn(), revoke: vi.fn(), copy: vi.fn() }))
vi.mock("../../../engine", () => ({ engine: { programs: fake, changes: () => () => {} } }))
vi.mock("./shell", () => ({ shell: { copy: fake.copy } }))

import Programs from "./programs"

const now = Date.now()
const program = { id: "p1", name: "Claude Code", write: true, expiresAt: now + 90 * 86_400_000, createdAt: now, lastUsedAt: null }
const old = { id: "p2", name: "Old laptop", write: false, expiresAt: now - 1000, createdAt: now, lastUsedAt: now - 2 * 3_600_000 }
beforeEach(() => {
  for (const f of Object.values(fake)) f.mockReset()
  fake.copy.mockResolvedValue(undefined)
})
afterEach(cleanup)

test("Integration: a new token ends on the address and the token for any AI, shown only then", async () => {
  fake.list.mockResolvedValueOnce([]).mockResolvedValue([program])
  fake.create.mockResolvedValue({ program, token: "zorel_mcp_secret", url: "https://zorel.test/mcp" })
  render(<Programs />)
  fireEvent.click(await screen.findByRole("button", { name: "Create token" }))
  fireEvent.change(await screen.findByLabelText("Name"), { target: { value: " Work laptop " } })
  fireEvent.click(screen.getByRole("button", { name: "Create" }))
  await waitFor(() => expect(fake.create).toHaveBeenCalledWith({ name: "Work laptop", write: true, days: 90 }))
  expect(await screen.findByText("https://zorel.test/mcp")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Copy: Token" }))
  await waitFor(() => expect(fake.copy).toHaveBeenCalledWith("zorel_mcp_secret"))
  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy()

  // The same two in one command, for Claude Code; a copy that fails is said.
  fireEvent.click(screen.getByRole("radio", { name: "Claude Code" }))
  const command = 'claude mcp add --scope user --transport http zorel https://zorel.test/mcp --header "Authorization: Bearer zorel_mcp_secret"'
  expect(await screen.findByText(command)).toBeTruthy()
  fake.copy.mockRejectedValueOnce(new Error("no clipboard"))
  fireEvent.click(screen.getByRole("button", { name: "Copy: Terminal command" }))
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't copy")
  fireEvent.click(screen.getByRole("button", { name: "Done" }))
  expect(await screen.findByText(/Read and edit · Never used · Valid until/)).toBeTruthy()
  expect(document.body.textContent).not.toContain("zorel_mcp_secret")
})

test("Integration: each token says what it may do and when it was used; revoking asks first, and a failure is said", async () => {
  fake.list.mockResolvedValue([program, old])
  fake.revoke.mockRejectedValueOnce(new Error("offline"))
  vi.spyOn(console, "error").mockImplementation(() => {})
  render(<Programs />)
  expect((await screen.findByText(/^Read only/)).textContent).toMatch(/Read only · Used 2.*ago · Expired/)
  fireEvent.click(screen.getByRole("button", { name: "Revoke Old laptop" }))
  expect(fake.revoke).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole("button", { name: "Revoke" }))
  await waitFor(() => expect(fake.revoke).toHaveBeenCalledWith("p2"))
  expect((await screen.findByRole("alert")).textContent).toContain("didn't work")
})
