import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({ workspaces: { createProject: vi.fn(), folders: vi.fn(), repositories: vi.fn(), refusalOf: (e: Error & { reason?: string }, say: (r: string) => string) => (e.reason ? say(e.reason) : e.message) }, settingsB: { servers: vi.fn(async (): Promise<unknown[]> => []), addServer: vi.fn(async () => ({ id: "s1" })), connectServer: vi.fn(async () => null) } }))
vi.mock("../engine", () => ({ engine }))

import { CATALOG } from "../screens/settings/sections-b/rules/connectors"
import { cleanTitle, NewProjectDialog } from "./shell-dialogs"

setLocale("en")
afterEach(cleanup)
beforeEach(() => {
  engine.workspaces.createProject.mockReset().mockResolvedValue({ id: "p9" })
  engine.workspaces.folders.mockReset()
  engine.workspaces.repositories.mockReset().mockResolvedValue({ git: "ready", repositories: [] })
})

test("a chat's name is trimmed, at most 80 characters, and never empty", () => {
  expect(cleanTitle("  Plan  ")).toBe("Plan")
  expect(cleanTitle("   ")).toBeUndefined()
  expect(cleanTitle("x".repeat(100))).toHaveLength(80)
})

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const nameNow = () => (screen.getByLabelText("Name") as HTMLInputElement).value
const create = () => fireEvent.click(screen.getByRole("button", { name: "Create project" }))

test("a name is enough: where the files live is never asked", async () => {
  const onCreated = vi.fn()
  render(<NewProjectDialog onClose={() => {}} onCreated={onCreated} />)
  expect(screen.queryByRole("radio")).toBeNull()
  type("Name", " Atlas ")
  create()
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith("p9"))
  expect(engine.workspaces.createProject).toHaveBeenCalledWith({ name: "Atlas", brief: "", path: null })
})

test("a private repository is found in the person's list, names the project and is what is sent", async () => {
  engine.workspaces.repositories.mockResolvedValue({ git: "ready", repositories: [{ name: "me/secret", url: "https://github.com/me/secret.git", private: true }, { name: "me/site", url: "https://github.com/me/site.git", private: false }] })
  render(<NewProjectDialog onClose={() => {}} onCreated={() => {}} />)
  await screen.findByRole("button", { name: /me\/site/ })
  type(/^Repository/, "secr")
  expect(screen.queryByRole("button", { name: /me\/site/ })).toBeNull()
  type("Name", "Mine")
  create()
  expect((await screen.findByRole("alert")).textContent).toContain("Pick a repository from the list")
  type("Name", "") // cleared: it follows again
  fireEvent.click(screen.getByRole("button", { name: /me\/secret.*Private/ }))
  expect(nameNow()).toBe("secret")
  create()
  await waitFor(() => expect(engine.workspaces.createProject).toHaveBeenCalledWith({ name: "secret", brief: "", path: null, repository: "https://github.com/me/secret.git" }))
})

test("without GitHub connected the dialog connects it, and what was typed stays", async () => {
  engine.workspaces.repositories.mockResolvedValueOnce({ git: "connect", repositories: [] }).mockResolvedValue({ git: "ready", repositories: [{ name: "me/app", url: "https://github.com/me/app.git", private: true }] })
  render(<MemoryRouter><NewProjectDialog onClose={() => {}} onCreated={() => {}} /></MemoryRouter>)
  type("Name", "Atlas")
  fireEvent.click(await screen.findByRole("button", { name: "Connect GitHub" }))
  fireEvent.change(await screen.findByLabelText("GitHub key"), { target: { value: "k" } })
  fireEvent.click(screen.getByRole("button", { name: "Connect" }))
  expect(await screen.findByRole("button", { name: /me\/app/ })).toBeTruthy()
  expect(nameNow()).toBe("Atlas")
  expect(engine.settingsB.addServer).toHaveBeenCalledWith(expect.objectContaining({ personal: true, env: { Authorization: "Bearer k" } }))
})

test("a new key replaces the only account's; with several, Settings asks whose it is and no key is touched", async () => {
  const github = (id: string, name: string) => ({ id, name, projectId: null, ownerId: "me", command: "", args: [], url: CATALOG.find((c) => c.id === "github")!.url, createdAt: 1 })
  engine.workspaces.repositories.mockRejectedValue(Object.assign(new Error("x"), { reason: "github_key" }))
  const open = async () => {
    const onClose = vi.fn()
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<NewProjectDialog onClose={onClose} onCreated={() => {}} />} />
          <Route path="/settings/connectors" element="the connectors" />
        </Routes>
      </MemoryRouter>
    )
    fireEvent.click(await screen.findByRole("button", { name: "Connect GitHub" }))
    return onClose
  }
  engine.settingsB.addServer.mockClear()
  engine.settingsB.servers.mockResolvedValueOnce([github("g1", "GitHub"), github("g2", "GitHub · Work")])
  const onClose = await open()
  expect(await screen.findByText("the connectors")).toBeTruthy()
  expect(onClose).toHaveBeenCalled()
  expect(engine.settingsB.connectServer).not.toHaveBeenCalled()
  cleanup()

  engine.settingsB.servers.mockResolvedValueOnce([github("g1", "GitHub")])
  await open()
  fireEvent.change(await screen.findByLabelText("GitHub key"), { target: { value: "k2" } })
  fireEvent.click(screen.getByRole("button", { name: "Connect" }))
  await waitFor(() => expect(engine.settingsB.connectServer).toHaveBeenCalledWith("g1", { Authorization: "Bearer k2" }))
  expect(engine.settingsB.addServer).not.toHaveBeenCalled()
})

test("what the engine refuses is said in words and the dialog stays", async () => {
  engine.workspaces.createProject.mockRejectedValue(Object.assign(new Error("x"), { reason: "github_access" }))
  render(<NewProjectDialog onClose={() => {}} onCreated={() => {}} />)
  type(/^Repository/, "https://github.com/me/other")
  create()
  expect((await screen.findByRole("alert")).textContent).toContain("doesn't reach this repository")
})

test("on this computer the folder is in sight, names the project, and its list opens folders", async () => {
  engine.workspaces.repositories.mockResolvedValue({ git: "own", repositories: [] })
  engine.workspaces.folders.mockImplementation(async (dir?: string) =>
    dir === "/home/me/dev" ? { dir, home: "/home/me", parent: "/home/me", folders: [], roots: undefined } : { dir: "/home/me", home: "/home/me", parent: null, folders: [{ name: "dev", path: "/home/me/dev", git: false }] }
  )
  render(<NewProjectDialog onClose={() => {}} onCreated={() => {}} />)
  await screen.findByLabelText(/^Folder on this computer/)
  expect(screen.queryByRole("button", { name: "Advanced" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Choose folder…" }))
  fireEvent.click(await screen.findByRole("button", { name: "Open dev" }))
  expect(await screen.findByText("No folders here")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Use this folder" }))
  await waitFor(() => expect((screen.getByLabelText(/^Folder on this computer/) as HTMLInputElement).value).toBe("/home/me/dev"))
  expect(nameNow()).toBe("dev")
})

test("on a server the folder waits under Advanced", async () => {
  render(<NewProjectDialog onClose={() => {}} onCreated={() => {}} />)
  expect(screen.queryByLabelText(/^Folder/)).toBeNull()
  fireEvent.click(await screen.findByRole("button", { name: "Advanced" }))
  type(/^Folder on the server/, "~/dev/app")
  create()
  await waitFor(() => expect(engine.workspaces.createProject).toHaveBeenCalledWith({ name: "app", brief: "", path: "~/dev/app" }))
})
