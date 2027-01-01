// A phone's tabs, its chats and its More page.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { Route, Routes, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

vi.mock("../engine", () => ({ engine: { changes: () => () => {}, workspaces: { paused: async () => false }, usage: {} } }))

import PhoneChats from "./phone-chats"
import PhoneMore from "./phone-more"
import { PhoneTabs } from "./phone-tabs"
import { chat, Shell } from "./test-support"

setLocale("en")
beforeEach(() => vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} })))
afterEach(() => (cleanup(), vi.unstubAllGlobals()))

const Where = () => <output data-testid="where">{useLocation().pathname}</output>
const show = (at: string) =>
  render(
    <Shell data={{ pending: 2, chats: [1, 2, 3, 4].map((n) => chat(`c${n}`, `Chat ${n}`, { createdAt: n })) }} at={at}>
      <Routes>
        <Route path="chats" element={<PhoneChats />} />
        <Route path="more" element={<PhoneMore />} />
        <Route path="*" element={null} />
      </Routes>
      <PhoneTabs />
      <Where />
    </Shell>
  )
const tabs = () => within(screen.getByRole("navigation"))

test("the tabs open the places and mark the open one; a place without a tab is More's", () => {
  show("/tasks")
  expect(tabs().getAllByRole("button").map((b) => b.textContent)).toEqual(["Home", "Chats", "Tasks", "Agents", "More"])
  expect(tabs().getByRole("button", { name: "Tasks" }).getAttribute("aria-current")).toBe("page")
  fireEvent.click(tabs().getByRole("button", { name: "More" }))
  fireEvent.click(screen.getByRole("button", { name: "Memory" }))
  expect(screen.getByTestId("where").textContent).toBe("/memory")
  expect(tabs().getByRole("button", { name: "More" }).getAttribute("aria-current")).toBe("page")
})

test("Chats lists every chat with its actions in sight; inside one there are no tabs", () => {
  show("/chats")
  expect(screen.getAllByRole("button", { name: /^Chat \d/ }).map((b) => b.textContent?.slice(0, 6))).toEqual(["Chat 4", "Chat 3", "Chat 2", "Chat 1"])
  expect(screen.getAllByRole("button", { name: /More.*Chat \d/ })).toHaveLength(4)
  fireEvent.click(screen.getByRole("button", { name: /^Chat 3/ }))
  expect(screen.getByTestId("where").textContent).toBe("/chat/c3")
  expect(screen.queryByRole("navigation")).toBeNull()
})

test("customer chats show where a number can be linked, even with none yet", () => {
  const more = (available: boolean) =>
    render(<Shell data={{ desk: { asked: true, available, numbers: [], conversationOf: new Map() } }} at="/more"><PhoneMore /></Shell>)
  more(false)
  expect(screen.queryByRole("button", { name: "Customer chats" })).toBeNull()
  cleanup()
  more(true)
  expect(screen.getByRole("button", { name: "Customer chats" })).toBeTruthy()
})
