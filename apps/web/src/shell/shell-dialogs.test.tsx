import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({ workspaces: { createProject: vi.fn(), folders: vi.fn(), refusalOf: (e: Error & { reason?: string }, say: (r: string) => string) => (e.reason ? say(e.reason) : e.message) } }))
vi.mock("../engine", () => ({ engine }))

import { cleanTitle, NewProjectDialog } from "./shell-dialogs"

setLocale("en")
afterEach(cleanup)
beforeEach(() => {
  engine.workspaces.createProject.mockReset().mockResolvedValue({ id: "p9" })
  engine.workspaces.folders.mockReset()
})

test("a chat's name is trimmed, at most 80 characters, and never empty", () => {
  expect(cleanTitle("  Plan  ")).toBe("Plan")
  expect(cleanTitle("   ")).toBeUndefined()
  expect(cleanTitle("x".repeat(100))).toHaveLength(80)
})

test("the name follows the folder until it is typed, and Add sends what the fields hold", async () => {
  const onCreated = vi.fn()
  render(<NewProjectDialog onClose={() => {}} onCreated={onCreated} />)
  fireEvent.click(screen.getByRole("radio", { name: "A folder" }))
  fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "/Users/me/dev/first" } })
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("first")
  fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "/Users/me/dev/second" } })
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("second")
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Atlas" } })
  fireEvent.change(screen.getByLabelText("Folder"), { target: { value: "/Users/me/dev/third" } })
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Atlas")
  fireEvent.click(screen.getByRole("button", { name: "Add project" }))
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith("p9"))
  expect(engine.workspaces.createProject).toHaveBeenCalledWith({ name: "Atlas", brief: "", path: "/Users/me/dev/third" })
})

test("a repository names the project, and a missing folder is said before anything is sent", async () => {
  render(<NewProjectDialog onClose={() => {}} onCreated={() => {}} />)
  fireEvent.click(screen.getByRole("radio", { name: "A git repository" }))
  fireEvent.change(screen.getByLabelText("Repository"), { target: { value: "https://github.com/me/zorel.git" } })
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("zorel")
  fireEvent.click(screen.getByRole("radio", { name: "A folder" }))
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Zorel" } })
  fireEvent.click(screen.getByRole("button", { name: "Add project" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Choose the folder.")
  expect(engine.workspaces.createProject).not.toHaveBeenCalled()
})

test("a folder the engine refuses is said in words and the dialog stays", async () => {
  engine.workspaces.createProject.mockRejectedValue(Object.assign(new Error("x"), { reason: "forbidden" }))
  render(<NewProjectDialog onClose={() => {}} onCreated={() => {}} />)
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "A" } })
  fireEvent.click(screen.getByRole("button", { name: "Add project" }))
  expect((await screen.findByRole("alert")).textContent).toContain("Zorel won't use")
})

test("the folder list opens a folder and uses the one shown", async () => {
  engine.workspaces.folders.mockImplementation(async (dir?: string) =>
    dir === "/home/me/dev" ? { dir, home: "/home/me", parent: "/home/me", folders: [], roots: undefined } : { dir: "/home/me", home: "/home/me", parent: null, folders: [{ name: "dev", path: "/home/me/dev", git: false }] }
  )
  render(<NewProjectDialog onClose={() => {}} onCreated={() => {}} />)
  fireEvent.click(screen.getByRole("radio", { name: "A folder" }))
  fireEvent.click(screen.getByRole("button", { name: "Choose folder…" }))
  fireEvent.click(await screen.findByRole("button", { name: "Open dev" }))
  expect(await screen.findByText("No folders here")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Use this folder" }))
  await waitFor(() => expect((screen.getByLabelText("Folder") as HTMLInputElement).value).toBe("/home/me/dev"))
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("dev")
})
