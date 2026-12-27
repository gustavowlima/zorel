// The Access rows: the question and its three answers, switches for what is on or off, and "this computer, unlocked" (host),
// which reads as Never and is saved as that.
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { MemoryRouter } from "react-router"
import { afterEach, expect, test, vi } from "vitest"

vi.mock("../../engine", () => ({ engine: { agents: { connectors: async () => [] }, settings: { computer: async () => ({ engine: "docker", problem: null }), computerState: async () => ({ state: "off", problem: null }) } } }))
vi.mock("../settings/computer-apps", () => ({ ComputerApps: () => null }))
vi.mock("../settings/shell", () => ({ shell: { isTeamServer: async () => true } }))

import { AccessTab } from "./access-tab"
import { accessOf, blankDraft, draftPayload, savedDraft, type Draft } from "./rules"
import type { Agent } from "./types"

afterEach(cleanup)

let now: Draft
function Page({ from }: { from: Draft }) {
  const [draft, setDraft] = useState(from)
  now = draft
  return <MemoryRouter><AccessTab draft={draft} setDraft={setDraft} homes={[]} /></MemoryRouter>
}
const checked = (name: string) => screen.getByRole("radio", { name }).getAttribute("aria-checked")

test("asks when to ask, says where it works, and web, browser and Linux are switches", async () => {
  render(<Page from={blankDraft(null)} />)
  expect(checked("Only outside the project")).toBe("true")
  expect(await screen.findByText(/^Works on the server, freely in the project folder/)).toBeTruthy()
  fireEvent.click(screen.getByRole("radio", { name: "Always" }))
  expect(now.access).toBe("ask")
  fireEvent.click(screen.getByRole("switch", { name: "Web search" }))
  fireEvent.click(screen.getByRole("switch", { name: "Isolated Linux" }))
  expect(now.permissions).toMatchObject({ web: false, browser: true, computer: "container" })
})

test("an agent saved with this computer unlocked shows Never, and lowering it really lowers it", () => {
  const agent = { ...blankDraft(null), id: "a1", failover: [], access: "ask", permissions: { web: true, browser: true, grants: {}, always: [], computer: "host" } } as unknown as Agent
  expect(accessOf(agent)).toBe("full")
  render(<Page from={savedDraft(agent, [])} />)
  expect(checked("Never")).toBe("true")
  expect(screen.getByRole("switch", { name: "Isolated Linux" })).toHaveProperty("checked", false)
  fireEvent.click(screen.getByRole("radio", { name: "Always" }))
  expect(draftPayload(now)).toMatchObject({ access: "ask", permissions: { computer: "none" } })
})
