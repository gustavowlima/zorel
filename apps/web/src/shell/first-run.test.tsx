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

test("Home stays with an agent, before the lists arrive, and once the guide is over", () => {
  show({ agents: [agent("a", "Ana")] }).unmount()
  show({ agents: [], loaded: false })
  expect(screen.getByText("home")).toBeTruthy()
  cleanup()
  saveFirstRunDone()
  show({ agents: [] })
  expect(screen.getByText("home")).toBeTruthy()
})
