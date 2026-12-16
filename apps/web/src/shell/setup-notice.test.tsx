import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, expect, test, vi } from "vitest"
import { MemoryRouter, useLocation } from "react-router"

const engine = vi.hoisted(() => ({ changes: () => () => {}, composer: { models: vi.fn(), accounts: vi.fn() } }))
vi.mock("../engine", () => ({ engine }))
import { SetupNotice, useMissing } from "./setup-notice"
import { ShellContext, type ShellData } from "./store"

const account = (loggedIn: boolean, limitedUntil: number | null = null) => ({ id: "claude-default", provider: "claude", label: "Claude", kind: "subscription", loggedIn, limitedUntil })
const agent = { id: "a", name: "Ana", archivedAt: null }
function Probe() {
  const missing = useMissing()
  const { pathname, search } = useLocation()
  return <>{missing ? <SetupNotice missing={missing} /> : <p>nothing missing</p>}<output>{pathname + search}</output></>
}
const show = (shell: object) => render(<ShellContext.Provider value={{ loaded: true, agents: [], chats: [], projects: [], ...shell } as unknown as ShellData}><MemoryRouter initialEntries={["/artifacts/1"]}><Probe /></MemoryRouter></ShellContext.Provider>)

beforeEach(() => {
  engine.composer.models.mockResolvedValue([])
  engine.composer.accounts.mockResolvedValue([account(true)])
})

test("no AI comes first, and its step opens the providers", async () => {
  engine.composer.accounts.mockResolvedValue([account(false)])
  show({})
  fireEvent.click(await screen.findByRole("button", { name: "Connect an AI" }))
  expect(screen.getByText("/settings/providers")).toBeTruthy()
})

test("with an AI and no agent, the new agent opens over the same screen", async () => {
  show({ agents: [{ ...agent, archivedAt: 1 }] })
  fireEvent.click(await screen.findByRole("button", { name: "Create agent" }))
  expect(screen.getByText("/artifacts/1?newAgent=1")).toBeTruthy()
})

test("says nothing with both, with an account at its limit, or while it isn't known", async () => {
  engine.composer.accounts.mockResolvedValue([account(true, Date.now() + 60_000)])
  const view = show({ agents: [agent] })
  await Promise.resolve()
  expect(screen.getByText("nothing missing")).toBeTruthy()
  view.unmount()
  engine.composer.accounts.mockRejectedValue(new Error("down"))
  show({ loaded: false })
  await Promise.resolve()
  expect(screen.getByText("nothing missing")).toBeTruthy()
})
