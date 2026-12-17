import { cleanup, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test } from "vitest"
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

test("before the lists arrive neither Home nor the guide is drawn, so Home never flashes ahead of the guide", () => {
  const first = show({ agents: [], loaded: false })
  expect(screen.queryByText("home")).toBeNull()
  expect(screen.queryByText("guide")).toBeNull()
  first.unmount()
  saveFirstRunDone()
  show({ agents: [], loaded: false }) // the guide is over here: nothing to wait for
  expect(screen.getByText("home")).toBeTruthy()
})
