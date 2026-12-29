import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const e = vi.hoisted(() => ({ list: vi.fn(), used: vi.fn(), useChat: vi.fn(), versions: vi.fn() }))
vi.mock("../../engine", () => ({
  engine: { changes: () => () => {}, chats: { list: e.list, agents: async () => [] }, artifacts: { chats: e.used, useChat: e.useChat, versions: e.versions } }
}))
vi.mock("../../screens/chat/chat-screen", () => ({ ChatScreen: ({ chatId }: { chatId: string }) => <p>open:{chatId}</p> }))
vi.mock("../../screens/chat/model/labels", () => ({ chatTitle: (c: { title: string }) => c.title }))
vi.mock("./draft-chat", () => ({ DraftChat: () => <p>draft</p> }))

import { ChatPanel } from "./chat-panel"

const artifact = { id: "d1", kind: "sheet", title: "Hotels", chatId: "c1", currentVersion: 1 } as never
const chats = [{ id: "c1", title: "Lisbon trip", agentIds: [] }, { id: "c2", title: "Budget", agentIds: [] }]

beforeEach(() => {
  setLocale("en")
  e.list.mockResolvedValue(chats)
  e.used.mockResolvedValue([{ chatId: "c2" }])
  e.useChat.mockResolvedValue(undefined)
  e.versions.mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const back = () => screen.queryByRole("button", { name: "Back to the source conversation" })
const show = () => render(<ChatPanel artifact={artifact} selection={null} close={() => {}} />)

test("the menu names the source conversation and one press returns to it", async () => {
  show()
  await screen.findByText("open:c2")
  fireEvent.click(screen.getByRole("button", { name: "Budget" }))
  const group = await screen.findByRole("group", { name: "Source conversation" })
  expect(group.textContent).toBe("Source conversationLisbon trip")
  expect(screen.getAllByRole("menuitem", { name: "Lisbon trip" })).toHaveLength(1)
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }) // the focus may still be on its way into the menu
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
  fireEvent.click(back()!)
  await screen.findByText("open:c1")
  expect(e.useChat).toHaveBeenCalledWith("d1", "c1")
  expect(back()).toBeNull()
})

test("a source conversation the person cannot read is neither listed nor offered", async () => {
  e.list.mockResolvedValue([chats[1]])
  show()
  await screen.findByText("open:c2")
  expect(back()).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Budget" }))
  await screen.findByRole("menu")
  expect(screen.queryByText("Source conversation")).toBeNull()
})
