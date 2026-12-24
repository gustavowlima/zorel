import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { MemoryRouter, Route, Routes } from "react-router"
import { saveFirstRunDone } from "../screens/onboarding/prefs"
import { FirstRun } from "./first-run"
import { ShellContext, type ShellData } from "./store"
import { agent, shellData } from "./test-support"

const show = (data: Partial<ShellData>) =>
  render(
    <ShellContext.Provider value={shellData(data)}>
      <MemoryRouter><Routes><Route index element={<FirstRun>home</FirstRun>} /><Route path="onboarding" element="guide" /></Routes></MemoryRouter>
    </ShellContext.Provider>
  )
beforeEach(() => localStorage.clear())
afterEach(cleanup)

test("a workspace with no agent of the person's opens the guide", () => {
  show({ agents: [agent("zorel", "Zorel", { builtin: "installer" })] })
  expect(screen.getByText("guide")).toBeTruthy()
})

test("Home stays with an agent, and once the guide is over", () => {
  show({ agents: [agent("a", "Ana")] }).unmount()
  saveFirstRunDone()
  show({ agents: [] })
  expect(screen.getByText("home")).toBeTruthy()
})

test("before the lists arrive neither Home nor the guide is drawn, so Home never flashes ahead of the guide, and it says it is loading", async () => {
  const first = show({ agents: [], loaded: false })
  expect(screen.queryByText("home")).toBeNull()
  expect(screen.queryByText("guide")).toBeNull()
  expect(await screen.findByRole("status")).toBeTruthy()
  first.unmount()
  saveFirstRunDone()
  show({ agents: [], loaded: false }) // the guide is over here: nothing to wait for
  expect(screen.getByText("home")).toBeTruthy()
})

test("with an agent of the person's Home opens even while another list is missing", () => {
  show({ agents: [agent("a", "Ana")], loaded: false, failed: "no engine" })
  expect(screen.getByText("home")).toBeTruthy()
})

test("lists that could not be read never leave the screen empty: it says so, without raw HTTP text, and tries again", () => {
  const reload = vi.fn()
  show({ agents: [], loaded: false, failed: "503 Service Unavailable: service unavailable", reload })
  expect(screen.getByRole("alert").textContent).not.toMatch(/503|service unavailable/i)
  fireEvent.click(screen.getByRole("button"))
  expect(reload).toHaveBeenCalledTimes(1)
})
