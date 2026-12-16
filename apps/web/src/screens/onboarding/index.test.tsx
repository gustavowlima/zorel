import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"
import { EngineError } from "@zorel/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { TEMPLATES } from "./rules"

const account = (over: Record<string, unknown> = {}) => ({ id: "acc-claude", label: "Claude", kind: "subscription", provider: "claude", isDefault: true, installed: true, loggedIn: true, loggingIn: false, identity: "ana@x.test", limitedUntil: null, usage: null, createdAt: 0, ...over })
const model = { id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "" }
const made = (over: Record<string, unknown> = {}) => ({ id: "a1", name: "Duda", title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "full", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, color: "coral", ...over })

const api = vi.hoisted(() => ({ accounts: vi.fn(), models: vi.fn(), cli: vi.fn(), install: vi.fn(), signIn: vi.fn(), createProject: vi.fn(), createAgent: vi.fn(), setSuggestions: vi.fn(), updateProject: vi.fn() }))
vi.mock("../../engine", () => ({ engine: { onboarding: api, projects: { update: api.updateProject }, changes: () => () => {} } }))

import { platform } from "../../platform"
const Where = () => <p data-testid="where">{useLocation().pathname}{useLocation().search}</p>
const start = async () => {
  const { default: Onboarding } = await import("./index")
  const view = render(<MemoryRouter initialEntries={["/onboarding"]}><Routes><Route path="*" element={<><Onboarding /><Where /></>} /></Routes></MemoryRouter>)
  return view.container
}
const page = (c: HTMLElement) => c.querySelector<HTMLElement>("[data-onboarding]")!
const press = (c: HTMLElement, key: string) => fireEvent.keyDown(page(c), { key })
const toStep = async (steps: number) => {
  // The footer's Continue, step after step; the words that make an agent are typed when Ask asks for them.
  for (let i = 0; i < steps; i++) {
    const wish = screen.queryByLabelText("What you want to hand off")
    if (wish) fireEvent.change(wish, { target: { value: "responder meus clientes" } })
    await waitFor(() => expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false), { timeout: 2000 })
    fireEvent.click(screen.getByRole("button", { name: "Continue" }))
  }
}

beforeEach(() => {
  localStorage.clear()
  api.accounts.mockResolvedValue([account()])
  api.models.mockResolvedValue([model])
  api.cli.mockResolvedValue([])
  api.createAgent.mockResolvedValue(made())
  api.createProject.mockResolvedValue({ id: "p1", name: "loja", brief: "", path: "/work/loja", agentIds: [], teamIds: [], sharedBrowser: false, createdAt: 0 })
  api.setSuggestions.mockResolvedValue({ enabled: true })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test("Enter walks the steps (Ask waits for words that make an agent), the arrows move trust, and Back walks back", async () => {
  const c = await start()
  const name = screen.getByLabelText("Your name")
  fireEvent.change(name, { target: { value: "Ana" } })
  fireEvent.keyDown(name, { key: "Enter" })
  await screen.findByText("Nice to meet you, Ana. I found your AIs.")
  await waitFor(() => expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false))
  press(c, "Enter")
  const wish = await screen.findByLabelText("What you want to hand off")
  fireEvent.keyDown(wish, { key: "Enter" })
  expect(screen.getByLabelText("What you want to hand off")).toBeTruthy()
  fireEvent.change(wish, { target: { value: "responder meus clientes" } })
  expect(await screen.findByPlaceholderText("Duda")).toBeTruthy()
  fireEvent.keyDown(wish, { key: "Enter" })
  await screen.findByText("How much can Duda do without asking you?")
  expect(screen.getByRole("radio", { name: /Works in the project folder/ }).getAttribute("aria-checked")).toBe("true")
  press(c, "ArrowLeft")
  expect(screen.getByRole("radio", { name: /Asks before anything/ }).getAttribute("aria-checked")).toBe("true")
  press(c, "Enter")
  await screen.findByText("A few system permissions", { exact: false })
  press(c, "Enter")
  await screen.findByText("Suggestions from your accounts")
  fireEvent.click(screen.getByRole("button", { name: "Back" }))
  await screen.findByText("A few system permissions", { exact: false })
  expect(screen.queryByRole("button", { name: "Back" })).toBeTruthy()
})

test("Back is on every step after the first", async () => {
  await start()
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  await screen.findByText("I found your AIs.")
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy()
})

test("finishing makes the agent from the template with the chosen access, names the person, and shows the ready screen", async () => {
  const c = await start()
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ana" } })
  await toStep(3) // → Trust
  fireEvent.click(screen.getByRole("radio", { name: /Full access/ }))
  await toStep(2) // → Suggest
  fireEvent.click(screen.getByRole("button", { name: "Turn on suggestions" }))
  await screen.findByText("Duda is ready, Ana.")
  expect(api.createProject).not.toHaveBeenCalled()
  const body = api.createAgent.mock.calls[0]![0]
  expect(body).not.toHaveProperty("projectId")
  expect(body).toMatchObject({ name: "Duda", access: "full", model: "claude-cli/sonnet", instructions: TEMPLATES[0]!.instructions, color: "coral" })
  expect(api.setSuggestions).toHaveBeenCalledWith(true)
  expect(localStorage.getItem("zorel.personName")).toBe("Ana")
})

test("'Not now' sends the answer false with the agent", async () => {
  await start()
  await toStep(5)
  fireEvent.click(await screen.findByRole("button", { name: "Not now" }))
  await screen.findByText("Duda is ready.")
  expect(api.setSuggestions).toHaveBeenCalledWith(false)
})

test("a work folder is made a project first, and the agent joins its crew (spec 041)", async () => {
  const c = await start()
  await toStep(4) // → Perms
  fireEvent.change(await screen.findByLabelText("Work folder"), { target: { value: "/work/loja" } })
  await toStep(1)
  fireEvent.click(await screen.findByRole("button", { name: "Not now" }))
  await waitFor(() => expect(api.createAgent).toHaveBeenCalled())
  expect(api.createProject).toHaveBeenCalledWith({ name: "loja", brief: "", path: "/work/loja" })
  await waitFor(() => expect(api.updateProject).toHaveBeenCalledWith("p1", { agentIds: ["a1"] }))
  expect(api.setSuggestions).toHaveBeenCalledWith(false)
})

test("'Do it later' on the permissions allows nothing and goes on", async () => {
  const c = await start()
  await toStep(4)
  fireEvent.change(await screen.findByLabelText("Work folder"), { target: { value: "/work/loja" } })
  fireEvent.click(screen.getByRole("button", { name: "Do it later" }))
  await screen.findByText("Suggestions from your accounts")
  fireEvent.click(screen.getByRole("button", { name: "Turn on suggestions" }))
  await waitFor(() => expect(api.createAgent).toHaveBeenCalled())
  expect(api.createProject).not.toHaveBeenCalled()
})

test("a failed finish says so and stays on the last step", async () => {
  api.createAgent.mockRejectedValue(new Error("down"))
  const c = await start()
  await toStep(5)
  fireEvent.click(await screen.findByRole("button", { name: "Turn on suggestions" }))
  expect(await screen.findByText("Couldn't read this")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Turn on suggestions" })).toBeTruthy()
})

test("Skip makes no agent, keeps the name typed so far and leaves the flag that keeps the first run away", async () => {
  await start()
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ana" } })
  fireEvent.click(screen.getByRole("button", { name: "Skip" }))
  expect(api.createAgent).not.toHaveBeenCalled()
  expect(localStorage.getItem("zorel.personName")).toBe("Ana")
  expect(localStorage.getItem("zorel.firstRunDone")).toBe("1")
  expect(screen.getByTestId("where").textContent).toBe("/")
})

test("the AIs step cannot go on until an AI is ready", async () => {
  api.models.mockResolvedValue([])
  await start()
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  await screen.findByText("Let me see what you already have.")
  await screen.findByText("Not found on this computer")
  expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(true)
})

test("the agy command is copied", async () => {
  api.cli.mockResolvedValue([{ id: "antigravity", name: "Antigravity", version: "1.0", latest: null, keeper: "zorel", behind: false, update: false }])
  const write = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true })
  await start()
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  fireEvent.click(await screen.findByRole("button", { name: "Copy" }))
  expect(write).toHaveBeenCalledWith("agy")
  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy()
})

test("a sign-in that waits offers its page again, and a failed install says the engine's reason", async () => {
  api.accounts.mockResolvedValue([account({ loggedIn: false })])
  api.signIn.mockResolvedValue({ url: "https://example.test/login" })
  const open = vi.spyOn(window, "open").mockReturnValue(null)
  await start()
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  fireEvent.click(await screen.findByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(open).toHaveBeenCalledWith("https://example.test/login", "_blank", "noopener"))
  api.accounts.mockResolvedValue([account({ loggedIn: false, loggingIn: true })])
  fireEvent.click(screen.getByRole("button", { name: "Check again" }))
  expect(await screen.findByRole("button", { name: "Open the sign-in page" })).toBeTruthy()
  const { installFailed } = await import("./index")
  expect(installFailed(new EngineError("x", { message: "Couldn't install Claude Code: npm is missing." }), "Claude Code")).toBe("Couldn't install Claude Code: npm is missing.")
  expect(installFailed(new Error("x"), "Claude Code")).toBe("Couldn't install Claude Code.")
})

test("'Use an API key' leads to the providers' settings", async () => {
  await start()
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  fireEvent.click(await screen.findByRole("button", { name: "Use an API key" }))
  expect(screen.getByTestId("where").textContent).toBe("/settings/providers")
})

test("the ready screen starts talking with the agent, or brings in someone else", async () => {
  const c = await start()
  await toStep(5)
  fireEvent.click(await screen.findByRole("button", { name: "Turn on suggestions" }))
  fireEvent.click(await screen.findByRole("button", { name: "Start talking" }))
  expect(screen.getByTestId("where").textContent).toBe("/?agent=a1&draft=responder%20meus%20clientes")
})

test("a ready-made card fills the agent, and its name and colour can change before it is made", async () => {
  await start()
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Ana" } })
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  await waitFor(() => expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false))
  fireEvent.click(screen.getByRole("button", { name: "Continue" }))
  fireEvent.click(await screen.findByRole("radio", { name: /Lia/ }))
  fireEvent.change(screen.getByPlaceholderText("Lia"), { target: { value: "Agenda da Ana" } })
  fireEvent.click(screen.getByRole("radio", { name: "Colour 3" }))
  for (let i = 0; i < 3; i++) {
    await waitFor(() => expect((screen.getByRole("button", { name: "Continue" }) as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByRole("button", { name: "Continue" }))
  }
  fireEvent.click(await screen.findByRole("button", { name: "Turn on suggestions" }))
  await waitFor(() => expect(api.createAgent).toHaveBeenCalled())
  expect(api.createAgent.mock.calls[0]![0]).toMatchObject({ name: "Agenda da Ana", instructions: TEMPLATES[1]!.instructions, color: "rose" })
})

test("'only Zorel' leaves the first run without making an agent", async () => {
  await start()
  await toStep(2)
  fireEvent.click(await screen.findByRole("button", { name: /talk to Zorel/ }))
  expect(api.createAgent).not.toHaveBeenCalled()
  expect(screen.getByTestId("where").textContent).toBe("/")
})

test("a connected Gemini row says Connected once, in its badge, and not again under its name", async () => {
  api.models.mockResolvedValue([model, { id: "antigravity/gemini", provider: "antigravity", kind: "subscription", available: true, hint: "" }])
  await start()
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  const row = (await screen.findByText("Gemini (Antigravity)")).closest("[data-row]") as HTMLElement
  expect(row.textContent?.match(/Connected|Signed in/g)).toEqual(["Connected"])
})

test("the white provider tiles carry the light class, so their letter is dark ink", async () => {
  await start()
  fireEvent.keyDown(screen.getByLabelText("Your name"), { key: "Enter" })
  await screen.findByText("I found your AIs.")
  expect(screen.getByText("C").hasAttribute("data-light")).toBe(true)
  expect(screen.getByText("L").hasAttribute("data-light")).toBe(false)
})

test("in a browser, what only the app can do is not asked: no invitation, no opening at login, no Accessibility", async () => {
  const supports = vi.spyOn(platform, "supports").mockReturnValue(false)
  await start()
  expect(screen.queryByRole("button", { name: "I have an invite to join a team" })).toBeNull()
  await toStep(4)
  expect(await screen.findByLabelText("Work folder")).toBeTruthy()
  expect(screen.queryByRole("switch")).toBeNull()
  expect(screen.queryByText("Accessibility")).toBeNull()
  supports.mockRestore()
})
