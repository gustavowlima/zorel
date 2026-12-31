import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({ workspaces: { searchMessages: vi.fn() } }))
vi.mock("../engine", () => ({ engine }))

import { Palette } from "./palette"
import { agent, chat, project, Shell } from "./test-support"

setLocale("en")
afterEach(cleanup)
beforeEach(() => engine.workspaces.searchMessages.mockReset().mockResolvedValue([]))

const data = { agents: [agent("a1", "Atlas", { title: "Team lead" })], chats: [chat("c1", "Trip plan"), chat("task", "A task", { parentId: "c1" })], projects: [project("p1", "Apotek")] }
const open = (shell = data) => {
  const onPick = vi.fn()
  render(<Shell data={shell}><Palette onClose={() => {}} onPick={onPick} /></Shell>)
  return { onPick, box: screen.getByRole("combobox") }
}

test("with nothing typed it lists the places to go to", () => {
  open()
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toContain("Notifications")
  expect(screen.queryByText("Trip plan")).toBeNull()
})

test("typing narrows chats (not tasks), projects, agents and places by name", () => {
  const { box } = open()
  fireEvent.change(box, { target: { value: "a" } })
  const names = screen.getAllByRole("option").map((o) => o.textContent)
  expect(names.some((n) => n?.startsWith("Trip plan"))).toBe(true)
  expect(names).toContain("Apotek")
  expect(names.some((n) => n?.startsWith("Atlas"))).toBe(true)
  expect(names.some((n) => n?.startsWith("A task"))).toBe(false)
})

test("the arrows move and Enter goes to the one selected", () => {
  const { box, onPick } = open()
  fireEvent.change(box, { target: { value: "trip" } })
  fireEvent.keyDown(box, { key: "Enter" })
  expect(onPick).toHaveBeenCalledWith({ go: "/chat/c1" })
  fireEvent.change(box, { target: { value: "home" } })
  fireEvent.keyDown(box, { key: "ArrowDown" })
  fireEvent.keyDown(box, { key: "ArrowUp" })
  fireEvent.keyDown(box, { key: "Enter" })
  expect(onPick).toHaveBeenLastCalledWith({ go: "/" })
})

test("toggling the sidebar is an entry", () => {
  const { box, onPick } = open()
  fireEvent.change(box, { target: { value: "show or hide" } })
  fireEvent.keyDown(box, { key: "Enter" })
  expect(onPick).toHaveBeenCalledWith({ toggleSidebar: true })
})

test("from two characters the messages are searched once typing has paused, and a hit opens its message", async () => {
  engine.workspaces.searchMessages.mockResolvedValue([{ chatId: "c1", messageId: "m9", snippet: "the invoice is late", at: Date.now() }])
  const { box, onPick } = open()
  fireEvent.change(box, { target: { value: "x" } })
  await new Promise((r) => setTimeout(r, 300))
  expect(engine.workspaces.searchMessages).not.toHaveBeenCalled()
  fireEvent.change(box, { target: { value: "invoice" } })
  fireEvent.click(await screen.findByRole("option", { name: /the invoice is late/ }))
  expect(engine.workspaces.searchMessages).toHaveBeenCalledWith("invoice")
  expect(onPick).toHaveBeenCalledWith({ go: "/chat/c1?at=m9" })
})

test("nothing found says so", async () => {
  const { box } = open()
  fireEvent.change(box, { target: { value: "zzzzqq" } })
  await waitFor(() => expect(screen.getByText("Nothing found.")).toBeTruthy())
})

test("a chip keeps one kind, whose list shows with nothing typed, and accents don't matter", () => {
  const { box, onPick } = open({ ...data, projects: [project("p1", "Apotek"), project("p2", "Ateliê da Ana")] })
  fireEvent.change(box, { target: { value: "atelie" } })
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Ateliê da Ana"])
  fireEvent.change(box, { target: { value: "" } })
  fireEvent.click(screen.getByRole("button", { name: "Projects" }))
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Apotek", "Ateliê da Ana"])
  fireEvent.keyDown(box, { key: "Enter" })
  expect(onPick).toHaveBeenCalledWith({ go: "/?project=p1" })
  fireEvent.click(screen.getByRole("button", { name: "Messages" }))
  expect(screen.getByText("Type at least two letters to look in the messages.")).toBeTruthy()
})
