// The vault's dialog and the card an agent's request shows: what is sent, and when the agent hears "yes".
import { setLocale } from "@zorel/i18n"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import type { Approval } from "../../shell/types"

const vault = vi.hoisted(() => ({ passwordMin: 6, list: vi.fn(), add: vi.fn(), change: vi.fn(), block: vi.fn() }))
const agents = vi.hoisted(() => ({ list: vi.fn() }))
vi.mock("../../engine", () => ({ engine: { vault, agents, changes: () => () => {} } }))

import { LoginDialog, type VaultItem } from "./login-dialog"
import { LoginRequestActions } from "./login-request"
import Vault from "../../screens/settings/sections-b/vault"

const item: VaultItem = { id: "v1", name: "Shop", origin: "https://shop.example", username: "ana", agentIds: ["a1"], unattended: false, hasPassword: true, createdAt: 1, updatedAt: 1 }
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }))
const canSave = () => !screen.getByRole("button", { name: "Save" }).hasAttribute("disabled")

beforeEach(() => {
  setLocale("en")
  for (const f of [vault.list, vault.add, vault.change, vault.block, agents.list]) f.mockReset()
})
afterEach(cleanup)

test("editing keeps the saved password unless one is typed; another address asks for it again", async () => {
  vault.change.mockResolvedValue(item)
  render(<LoginDialog item={item} onClose={() => {}} onSaved={() => {}} />)
  expect((screen.getByLabelText("Password") as HTMLInputElement).value).toBe("")
  expect(canSave()).toBe(true)
  type("Sign-in address", "https://other.example")
  expect(canSave()).toBe(false)
  type("Password", "short")
  expect(canSave()).toBe(false)
  type("Sign-in address", "shop.example/login")
  type("Password", "")
  save()
  await waitFor(() => expect(vault.change).toHaveBeenCalledWith("v1", { name: "Shop", site: "shop.example/login", username: "ana", agentIds: ["a1"] }))
})

const request = { id: "r1", tool: "zorel_vault_request", summary: "https://shop.example", agentId: "a2", args: "" } as Approval

test("a request says yes only after the login is saved, with the agent on it", async () => {
  vault.list.mockResolvedValue([])
  let saved: (i: VaultItem) => void = () => {}
  vault.add.mockReturnValue(new Promise((done) => (saved = done)))
  const onDecide = vi.fn()
  render(<LoginRequestActions approval={request} focus onDecide={onDecide} />)
  fireEvent.click(screen.getByRole("button", { name: "Save login" }))
  await screen.findByLabelText("Password")
  type("Password", "long-enough")
  save()
  await waitFor(() => expect(vault.add).toHaveBeenCalledWith({ name: "shop.example", site: "https://shop.example", username: "", password: "long-enough", agentIds: ["a2"], unattended: false }))
  expect(onDecide).not.toHaveBeenCalled()
  saved(item)
  await waitFor(() => expect(onDecide).toHaveBeenCalledExactlyOnceWith("approved"))
})

test("a login already saved for the site opens to add the agent to it; Not now declines", async () => {
  vault.list.mockResolvedValue([item])
  vault.change.mockResolvedValue(item)
  const onDecide = vi.fn()
  render(<LoginRequestActions approval={request} focus onDecide={onDecide} />)
  fireEvent.click(screen.getByRole("button", { name: "Not now" }))
  expect(onDecide).toHaveBeenLastCalledWith("denied")
  fireEvent.click(screen.getByRole("button", { name: "Save login" }))
  await screen.findByLabelText("Password")
  save()
  await waitFor(() => expect(vault.change).toHaveBeenCalledWith("v1", expect.objectContaining({ agentIds: ["a1", "a2"] })))
})

test("a closed vault says which agent closes it, and takes no new login", async () => {
  vault.list.mockResolvedValue([])
  vault.block.mockResolvedValue({ why: "full", agentIds: ["a1"] })
  agents.list.mockResolvedValue([{ id: "a1", name: "Lupa", access: "full", archivedAt: null }])
  render(<Vault />)
  expect(await screen.findByText(/could read saved passwords: Lupa/)).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Add login" })).toBeNull()
  expect(screen.queryByText("No logins saved")).toBeNull()
})

test("a missing sandbox gives a setup link and can be rechecked", async () => {
  vault.list.mockResolvedValue([])
  vault.block.mockResolvedValueOnce({ why: "sandbox", agentIds: [] }).mockResolvedValue(null)
  agents.list.mockResolvedValue([])
  render(<Vault />)
  const guide = await screen.findByRole("link", { name: "Open the isolation guide" })
  expect(guide.getAttribute("href")).toContain("#the-agents-sandbox")
  expect(screen.queryByRole("button", { name: "Add login" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Check again" }))
  expect(await screen.findByRole("button", { name: "Add login" })).toBeTruthy()
})

test("editing a login while the vault is closed can update its name without accepting a password", async () => {
  vault.change.mockResolvedValue(item)
  render(<LoginDialog item={item} passwordLocked onClose={() => {}} onSaved={() => {}} />)
  expect(screen.queryByLabelText("Password")).toBeNull()
  expect(screen.getByLabelText<HTMLInputElement>("Sign-in address").readOnly).toBe(true)
  type("Username or email", "another-user")
  save()
  await waitFor(() => expect(vault.change).toHaveBeenCalledWith("v1", { name: "Shop", site: "https://shop.example", username: "another-user", agentIds: ["a1"] }))
})
