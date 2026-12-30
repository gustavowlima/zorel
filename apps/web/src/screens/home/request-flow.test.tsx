// The first request (plan P0.2): written once, it survives the agent setup, comes back with who was made and is never sent alone.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { MemoryRouter, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: () => () => {},
  workspaces: { today: async () => ({ from: 1, needs: [], found: [], quiet: 0 }), routines: async () => [], activity: async () => {}, createChat: vi.fn(), paused: async () => false },
  routines: { week: async () => ({ runs: [], planned: [] }) },
  composer: { send: vi.fn(), models: async () => [{ id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "" }], accounts: async () => [] },
  chats: { memories: async () => [] },
  artifacts: { list: async () => [] },
  agenda: { list: async () => ({ account: null, items: [] }) },
  agents: { models: async () => [{ id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "", name: "Sonnet" }], connectors: async () => [], draft: vi.fn(), create: vi.fn() }
}))
vi.mock("../../engine", () => ({ engine }))

import { NewAgentHost } from "../agents/new-agent/new-agent-host"
import { ShellContext } from "../../shell/store"
import { shellData } from "../../shell/test-support"
import Home from "./index"
import { forgetAll } from "./memory"

setLocale("en")
afterEach(cleanup)
beforeEach(() => {
  forgetAll()
  vi.clearAllMocks()
  engine.agents.draft.mockReset().mockRejectedValue(new Error("x"))
})

const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>
const show = () =>
  render(
    <MemoryRouter>
      <ShellContext.Provider value={shellData({ agents: [], chats: [] })}>
        <Home />
        <NewAgentHost />
        <Where />
      </ShellContext.Provider>
    </MemoryRouter>
  )
const box = () => screen.getByLabelText("Message", { selector: "textarea" }) as HTMLTextAreaElement

test("choosing a template returns to the unsent request with its agent selected, even on a double click", async () => {
  engine.agents.create.mockResolvedValue({ id: "research" })
  show()
  fireEvent.change(box(), { target: { value: "Compare three hotels" } })
  fireEvent.click(await screen.findByRole("button", { name: "Choose an agent template" }))
  fireEvent.click(await screen.findByTestId("template-researcher"))
  const create = await screen.findByRole("button", { name: "Create Caio" })
  await waitFor(() => expect(create.hasAttribute("disabled")).toBe(false))
  fireEvent.click(create)
  fireEvent.click(create)
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/?agent=research"))
  expect(engine.agents.create).toHaveBeenCalledTimes(1)
  expect(box().value).toBe("Compare three hotels")
  expect(engine.composer.send).not.toHaveBeenCalled()
  expect(engine.workspaces.createChat).not.toHaveBeenCalled()
})

test("Prepare agent carries the request, keeps it through a failure and a cancel, and sends nothing", async () => {
  show()
  fireEvent.change(box(), { target: { value: "Compare three hotels" } })
  expect(screen.queryByRole("region", { name: "Suggestions" })).toBeNull()
  fireEvent.click(await screen.findByRole("button", { name: "Prepare agent" }))
  const generate = await screen.findByRole("button", { name: "Suggest agents" })
  expect((screen.getByRole("dialog").querySelector("textarea") as HTMLTextAreaElement).value).toBe("Compare three hotels")
  await waitFor(() => expect(generate.hasAttribute("disabled")).toBe(false))
  fireEvent.click(generate)
  expect(await screen.findByRole("button", { name: "Try again" })).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Close" }))
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  expect(box().value).toBe("Compare three hotels")
  expect(engine.workspaces.createChat).not.toHaveBeenCalled()
  expect(engine.agents.create).not.toHaveBeenCalled()
})

test("leaving Home and coming back keeps what was written", async () => {
  const first = show()
  fireEvent.change(box(), { target: { value: "hello" } })
  first.unmount()
  show()
  expect(box().value).toBe("hello")
})
