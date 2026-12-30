import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"
import { EngineError } from "@zorel/client"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { TEMPLATES } from "./rules"

const account = (over: Record<string, unknown> = {}) => ({ id: "acc-claude", label: "Claude", kind: "subscription", provider: "claude", isDefault: true, installed: true, loggedIn: true, loggingIn: false, identity: "ana@x.test", limitedUntil: null, usage: null, createdAt: 0, ...over })
const model = { id: "claude-cli/sonnet", provider: "claude-cli", kind: "subscription", available: true, hint: "" }
const made = (over: Record<string, unknown> = {}) => ({ id: "a1", name: "Duda", title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "full", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget: null, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0, color: "coral", ...over })

const api = vi.hoisted(() => ({ accounts: vi.fn(), models: vi.fn(), cli: vi.fn(), install: vi.fn(), signIn: vi.fn(), createAgent: vi.fn(), team: vi.fn() }))
vi.mock("../../engine", () => ({ engine: { onboarding: api, panels: { team: api.team }, settings: { signIn: api.signIn }, agents: { list: async () => [] }, changes: () => () => {} } }))

import { platform } from "../../platform"
const Where = () => <p data-testid="where">{useLocation().pathname}{useLocation().search}</p>
const start = async () => {
  const { default: Onboarding } = await import("./index")
  const view = render(<MemoryRouter initialEntries={["/onboarding"]}><Routes><Route path="*" element={<><Onboarding /><Where /></>} /></Routes></MemoryRouter>)
  return view.container
}
const main = () => document.getElementById("onboarding-continue") as HTMLButtonElement
/** Enter on a step: the form it is. (jsdom doesn't submit on a key.) */
const enter = () => fireEvent.submit(document.querySelector("form")!)
const toAsk = async (name = "") => {
  await start()
  fireEvent.change(screen.getByLabelText("Your name"), { target: { value: name } })
  enter()
  fireEvent.click(await screen.findByRole("button", { name: "Write it my way" }))
  return screen.findByLabelText("What you want to hand off")
}
/** From the agent to the last step. */
const pastTrust = async () => {
  enter()
  await screen.findByRole("heading", { name: /without asking/ })
  enter()
  await waitFor(() => expect(main().disabled).toBe(false))
}
/** On to the last step, with Duda chosen. */
const toAis = async (name = "") => {
  answer(await toAsk(name), "responder meus clientes")
  enter()
  await screen.findByRole("heading", { name: "Meet Duda" })
  await pastTrust()
}
const answer = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  api.accounts.mockResolvedValue([account()])
  api.models.mockResolvedValue([model])
  api.cli.mockResolvedValue([])
  api.createAgent.mockResolvedValue(made())
  api.team.mockResolvedValue(undefined)
})

const team = (id: string, name: string) => ({ me: { id, role: "member" }, members: [{ userId: id, name }] })
const nameField = () => screen.getByLabelText("Your name") as HTMLInputElement

test("an invited account finds its name suggested, and can change it", async () => {
  api.team.mockResolvedValue(team("u1", "Bia Souza"))
  await start()
  await waitFor(() => expect(nameField().value).toBe("Bia Souza"))
  answer(nameField(), "Bia")
  enter()
  await waitFor(() => expect(localStorage.getItem("zorel.personName.u1")).toBe("Bia"))
  expect(localStorage.getItem("zorel.personName")).toBeNull()
})

test("the saved name of an account wins, and another account never sees it", async () => {
  localStorage.setItem("zorel.personName", "Ana")
  localStorage.setItem("zorel.personName.u1", "Bia")
  api.team.mockResolvedValue(team("u1", "Bia Souza"))
  await start()
  await waitFor(() => expect(nameField().value).toBe("Bia"))
  cleanup()
  api.team.mockResolvedValue(team("u2", "Caio"))
  await start()
  await waitFor(() => expect(nameField().value).toBe("Caio"))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test("Enter walks the steps; the second waits for words that make an agent, and Back walks back", async () => {
  const wish = await toAsk("Ana")
  expect(screen.getByRole("heading").textContent).toBe("What do you want off your plate, Ana?")
  expect(main().disabled).toBe(true)
  enter()
  expect(screen.getByRole("heading").textContent).toContain("off your plate")
  answer(wish, "responder meus clientes")
  enter()
  expect(await screen.findByRole("heading", { name: "Meet Duda" })).toBeTruthy()
  await waitFor(() => expect(document.activeElement).toBe(main()))
  await pastTrust()
  expect(await screen.findByRole("heading", { name: "I found an AI for Duda" })).toBeTruthy()
  expect(main().textContent).toBe("Create Duda")
  await waitFor(() => expect(document.activeElement).toBe(main()))
  expect(api.createAgent).not.toHaveBeenCalled()
  const back = () => fireEvent.click(screen.getByRole("button", { name: "Back" }))
  back()
  await screen.findByRole("heading", { name: "How much may Duda do without asking?" })
  back()
  await screen.findByRole("heading", { name: "Meet Duda" })
  back()
  expect((await screen.findByLabelText("What you want to hand off") as HTMLInputElement).value).toBe("responder meus clientes")
  back()
  expect((await screen.findByLabelText("Your name") as HTMLInputElement).value).toBe("Ana")
  expect(screen.queryByRole("button", { name: "Back" })).toBeNull()
})

test("the poster shows what each level of autonomy does alone", async () => {
  answer(await toAsk(), "responder meus clientes")
  enter()
  await screen.findByRole("heading", { name: "Meet Duda" })
  enter()
  await screen.findByRole("heading", { name: /without asking/ })
  const alone = () => document.querySelectorAll("[data-alone]").length
  expect(alone()).toBe(3)
  fireEvent.click(screen.getByRole("radio", { name: "Asks first" }))
  expect(alone()).toBe(1)
  enter()
  await waitFor(() => expect(main().disabled).toBe(false))
  enter()
  await waitFor(() => expect(api.createAgent.mock.calls[0]?.[0]).toMatchObject({ access: "ask" }))
})

test("the answers wait while the person is away on the providers' page", async () => {
  await toAis("Ana")
  fireEvent.click(await screen.findByRole("button", { name: "Use an API key" }))
  expect(screen.getByTestId("where").textContent).toBe("/settings/providers")
  cleanup()
  await start()
  expect(await screen.findByRole("heading", { name: /Duda/ })).toBeTruthy()
  expect(sessionStorage.length).toBe(0)
  await waitFor(() => expect(main().disabled).toBe(false))
  enter()
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/?agent=a1&draft=responder%20meus%20clientes"))
})

test("creating the agent lands on Home with it and the person's words in the box", async () => {
  await toAis("Ana")
  enter()
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/?agent=a1&draft=responder%20meus%20clientes"))
  expect(api.createAgent.mock.calls[0]![0]).toMatchObject({ name: "Duda", access: "workspace", model: "claude-cli/sonnet", instructions: TEMPLATES[0]!.instructions, color: "coral" })
  expect(localStorage.getItem("zorel.personName")).toBe("Ana")
  expect(localStorage.getItem("zorel.firstRunDone")).toBe("1")
})

test("a ready answer writes the field, and the agent's name and colour can change before it is made", async () => {
  await toAsk()
  fireEvent.click(screen.getByRole("button", { name: "See the options" }))
  fireEvent.click(screen.getByRole("button", { name: "Organize my week" }))
  expect(screen.getByRole("button", { name: "Organize my week" }).getAttribute("aria-pressed")).toBe("true")
  enter()
  answer(screen.getByLabelText("Agent's name"), "Agenda da Ana")
  fireEvent.click(screen.getByRole("radio", { name: "Colour 3" }))
  await pastTrust()
  expect(main().textContent).toBe("Create Agenda da Ana")
  enter()
  await waitFor(() => expect(api.createAgent).toHaveBeenCalled())
  expect(api.createAgent.mock.calls[0]![0]).toMatchObject({ name: "Agenda da Ana", instructions: TEMPLATES[1]!.instructions, color: "rose" })
})

test("a failed creation says so, stays, and can be tried again", async () => {
  api.createAgent.mockRejectedValueOnce(new Error("down"))
  await toAis()
  enter()
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't create the agent. Try again.")
  expect(localStorage.getItem("zorel.firstRunDone")).toBeNull()
  enter()
  await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("agent=a1"))
})

test("Skip makes no agent, keeps the name typed so far and leaves the flag that keeps the first run away", async () => {
  await start()
  answer(screen.getByLabelText("Your name"), "Ana")
  fireEvent.click(screen.getByRole("button", { name: "Skip" }))
  expect(api.createAgent).not.toHaveBeenCalled()
  await waitFor(() => expect(localStorage.getItem("zorel.personName")).toBe("Ana"))
  expect(localStorage.getItem("zorel.firstRunDone")).toBe("1")
  expect(screen.getByTestId("where").textContent).toBe("/")
})

test("with no AI the step says so and still goes on", async () => {
  api.accounts.mockResolvedValue([account({ loggedIn: false })])
  api.models.mockResolvedValue([])
  await toAis()
  expect(screen.getByRole("heading").textContent).toBe("Give Duda an AI")
  expect(screen.getByText(/Duda can't reply yet/)).toBeTruthy()
  expect(main().textContent).toBe("Connect later")
  expect(document.activeElement).not.toBe(main())
  enter()
  await waitFor(() => expect(api.createAgent).toHaveBeenCalled())
})

test("a computer that can't be read doesn't hold the person", async () => {
  api.accounts.mockRejectedValue(new Error("down"))
  await toAis()
  expect(screen.getByRole("alert").textContent).toContain("Couldn't check this computer")
  expect(main().textContent).toBe("Connect later")
})

test("the agy command is copied", async () => {
  api.cli.mockResolvedValue([{ id: "antigravity", name: "Antigravity", version: "1.0", latest: null, keeper: "zorel", behind: false, update: false }])
  const write = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", { value: { writeText: write }, configurable: true })
  await toAis()
  fireEvent.click(await screen.findByRole("button", { name: "Copy" }))
  expect(write).toHaveBeenCalledWith("agy")
  expect(await screen.findByRole("button", { name: "Copied" })).toBeTruthy()
})

test("a sign-in that waits offers its page again, and a failed install says the engine's reason", async () => {
  api.accounts.mockResolvedValue([account({ loggedIn: false })])
  api.signIn.mockResolvedValue({ url: "https://example.test/login" })
  const open = vi.spyOn(window, "open").mockReturnValue(null)
  await toAis()
  fireEvent.click(await screen.findByRole("button", { name: "Sign in" }))
  await waitFor(() => expect(open).toHaveBeenCalledWith("https://example.test/login", "_blank", "noopener"))
  api.accounts.mockResolvedValue([account({ loggedIn: false, loggingIn: true })])
  fireEvent.click(screen.getByRole("button", { name: "Check again" }))
  expect(await screen.findByRole("button", { name: "Open the sign-in page" })).toBeTruthy()
  const { installFailed } = await import("./use-ais")
  expect(installFailed(new EngineError("x", { message: "Couldn't install Claude Code: npm is missing." }), "Claude Code")).toBe("Couldn't install Claude Code: npm is missing.")
  expect(installFailed(new Error("x"), "Claude Code")).toBe("Couldn't install Claude Code.")
})

test("on a server, where the sign-in waits for a code, its window shows what to do", async () => {
  api.accounts.mockResolvedValue([account({ loggedIn: false })])
  api.signIn.mockResolvedValue({ url: "https://example.test/login", output: "Enter ABCD-1234 on the page" })
  const open = vi.spyOn(window, "open").mockReturnValue(null)
  open.mockClear()
  await toAis()
  fireEvent.click(await screen.findByRole("button", { name: "Sign in" }))
  expect(await screen.findByText("ABCD-1234")).toBeTruthy()
  expect(open).not.toHaveBeenCalled()
})

test("a connected Gemini row says Connected once, in its badge, and not again under its name", async () => {
  api.models.mockResolvedValue([model, { id: "antigravity/gemini", provider: "antigravity", kind: "subscription", available: true, hint: "" }])
  await toAis()
  const row = (await screen.findByText("Gemini (Antigravity)")).closest("[data-row]") as HTMLElement
  expect(row.textContent?.match(/Connected|Signed in/g)).toEqual(["Connected"])
})

test("in a browser an invitation, which only the app can take, is not offered", async () => {
  const supports = vi.spyOn(platform, "supports").mockReturnValue(false)
  await start()
  expect(screen.queryByRole("button", { name: "I have an invite to join a team" })).toBeNull()
  supports.mockRestore()
})
