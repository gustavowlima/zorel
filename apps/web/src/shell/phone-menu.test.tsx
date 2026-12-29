// The Zorel menu on a phone: the latest chats, every place, and an action in sight for what a computer keeps under the right button.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { useLocation } from "react-router"
import { afterEach, expect, test, vi } from "vitest"

vi.mock("../engine", () => ({ engine: { changes: () => () => {}, workspaces: {}, usage: {} } }))

import { PhoneMenu } from "./phone-menu"
import { chat, Shell } from "./test-support"
import { PhoneMenuOpener, TopBar } from "./top-bar"

setLocale("en")
afterEach(cleanup)

const Where = () => <output data-testid="where">{useLocation().pathname}</output>
const show = () =>
  render(
    <Shell data={{ pending: 2, chats: [1, 2, 3, 4].map((n) => chat(`c${n}`, `Chat ${n}`, { createdAt: n })) }} at="/tasks">
      <PhoneMenu isOpen onClose={() => {}} onSearch={() => {}} pause={{ paused: false, toggle: () => {} }} />
      <Where />
    </Shell>
  )

test("the menu has the latest chats and every place, the open one marked", () => {
  show()
  const nav = within(screen.getByRole("navigation"))
  expect(nav.getAllByRole("button", { name: /^Chat \d/ }).map((b) => b.textContent?.slice(0, 6))).toEqual(["Chat 4", "Chat 3", "Chat 2"])
  expect(nav.getByRole("button", { name: "Tasks" }).getAttribute("aria-current")).toBe("page")
  fireEvent.click(nav.getByRole("button", { name: "Projects" }))
  expect(screen.getByTestId("where").textContent).toBe("/projects")
})

test("See all lists the other chats, each with its actions in sight", () => {
  show()
  fireEvent.click(screen.getByRole("button", { name: "See all" }))
  expect(screen.getAllByRole("button", { name: /^Chat \d/ })).toHaveLength(4)
  expect(screen.getAllByRole("button", { name: /More.*Chat \d/ })).toHaveLength(4)
})

test("a place shows the mark that opens the menu; a page inside one shows Back in its stead", () => {
  const open = vi.fn()
  const bar = (back?: { label: string; onPress: () => void }) => (
    <Shell data={{ pending: 2 }}><PhoneMenuOpener.Provider value={open}><TopBar title="Tasks" {...(back && { back })} /></PhoneMenuOpener.Provider></Shell>
  )
  const { unmount } = render(bar())
  fireEvent.click(screen.getByRole("button", { name: /^Navigation/ }))
  expect(open).toHaveBeenCalledOnce()
  unmount()
  render(bar({ label: "Back", onPress: () => {} }))
  expect(screen.queryByRole("button", { name: /^Navigation/ })).toBeNull()
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy()
})
