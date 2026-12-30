import { clearResourceCache } from "../../state/resource"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { DAY, dayOf } from "./rules"

const now = Date.now()
const today = dayOf(now)
const row = (agentId: string | null, accountId: string | null) => ({ day: today, projectId: null, agentId, model: "claude-cli/sonnet", accountId, turns: 3, inputTokens: 9000, outputTokens: 1000, cachedTokens: 0, durationMs: 6000, cost: 0.3, billing: "subscription" as const })
const agent = (id: string, name: string, tokenBudget: number | null) => ({ id, name, title: "", description: "", instructions: "", model: "claude-cli/sonnet", accountId: null, effort: null, failover: [], access: "workspace", permissions: { web: true, browser: true, grants: {}, always: [] }, archivedAt: null, tokenBudget, budgetPeriod: "month", replyTokens: null, memory: "ask", knowledge: "read", createdAt: 0 })
const account = { id: "work", label: "Work", kind: "subscription", provider: "claude-cli", isDefault: true, identity: "Claude Team", installed: true, loggedIn: true, loggingIn: false, limitedUntil: null, createdAt: 0, usage: { readAt: now, windows: [{ id: "five_hour", usedPercent: 21, resetsAt: now + 3_600_000 }, { id: "seven_day", usedPercent: 72, resetsAt: now + 3 * DAY }] } }

const usage = vi.hoisted(() => ({ days: vi.fn(), top: vi.fn(), history: vi.fn(), accounts: vi.fn(), readLimits: vi.fn(), agents: vi.fn(), models: vi.fn(), projects: vi.fn() }))
vi.mock("../../engine", () => ({ engine: { usage, changes: () => () => {} } }))

const Where = () => <p data-testid="where">{useLocation().pathname}{useLocation().search}</p>
const page = async () => {
  const { default: Usage } = await import("./index")
  render(<MemoryRouter><Routes><Route path="*" element={<><Usage /><Where /></>} /></Routes></MemoryRouter>)
}

beforeEach(() => {
  clearResourceCache()
  usage.days.mockResolvedValue([row("ana", "work"), row("bia", null)])
  usage.top.mockResolvedValue([{ turnId: "t1", chatId: "c1", chatTitle: "Ideas", agentId: null, model: "claude-cli/sonnet", accountId: null, inputTokens: 1200, outputTokens: 300, cost: 0.5, billing: "api", at: now }])
  usage.history.mockResolvedValue([])
  usage.accounts.mockResolvedValue([account])
  usage.readLimits.mockResolvedValue(account)
  usage.agents.mockResolvedValue([agent("ana", "Ana", 1_000_000), agent("bia", "Bia", null)])
  usage.models.mockResolvedValue([])
  usage.projects.mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test("the page shows the total, the agents, the subscription and the top reply, and reads the limits once on open", async () => {
  await page()
  expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy()
  await screen.findByRole("button", { name: "Ana" })
  expect(screen.getByRole("button", { name: "Bia" })).toBeTruthy()
  expect(screen.getByText("Most used model").nextSibling?.textContent).toBe("Sonnet")
  expect(screen.getByRole("slider", { name: /per day, by model/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("radio", { name: "Total" }))
  expect(screen.getByRole("slider", { name: /next 7 days at this pace/ })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Work" })).toBeTruthy()
  expect(screen.getByRole("button", { name: /^Ideas · / })).toBeTruthy()
  await waitFor(() => expect(usage.readLimits).toHaveBeenCalledWith("work", false))
})

test("a click on an agent's row filters the page to it, and a second click shows every agent", async () => {
  await page()
  const ana = await screen.findByRole("button", { name: "Ana" })
  fireEvent.click(ana)
  expect(screen.getByRole("button", { name: "Ana" }).getAttribute("aria-pressed")).toBe("true")
  expect(screen.queryByRole("button", { name: "Bia" })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Ana" }))
  expect(screen.getByRole("button", { name: "Bia" })).toBeTruthy()
})

test("the hint speaks of limits only when an agent has one, and a single line on the chart says its model", async () => {
  await page()
  await screen.findByRole("button", { name: "Ana" })
  expect(screen.getByText(/monthly limit/)).toBeTruthy()
  fireEvent.click(screen.getByRole("radio", { name: "Model" }))
  expect(document.querySelector(".zr-usage-plot")!.textContent).toContain("Sonnet")
  cleanup()
  clearResourceCache()
  usage.agents.mockResolvedValue([agent("ana", "Ana", null), agent("bia", "Bia", null)])
  await page()
  expect(await screen.findByText("What each agent used in this range.")).toBeTruthy()
})

test("the metric switch moves cost to tokens", async () => {
  await page()
  await screen.findByRole("button", { name: "Ana" })
  expect(screen.getByRole("slider", { name: /^Cost per day/ })).toBeTruthy()
  fireEvent.click(screen.getByRole("radio", { name: "Tokens" }))
  expect(screen.getByRole("slider", { name: /^Tokens per day/ })).toBeTruthy()
})

test("an account's line opens its sheet with each window, Read again and Manage", async () => {
  await page()
  fireEvent.click(await screen.findByRole("button", { name: "Work" }))
  const sheet = await screen.findByRole("dialog", { name: "Work" })
  expect(sheet.textContent).toContain("Weekly")
  fireEvent.click(screen.getByRole("button", { name: "Read again" }))
  await waitFor(() => expect(usage.readLimits).toHaveBeenCalledWith("work", true))
  fireEvent.click(screen.getByRole("button", { name: "Manage account" }))
  await waitFor(() => expect(screen.getByTestId("where").textContent).toBe("/settings/providers?provider=claude-cli"))
})

test("a top reply opens its chat", async () => {
  await page()
  fireEvent.click(await screen.findByRole("button", { name: /^Ideas · / }))
  expect(screen.getByTestId("where").textContent).toBe("/chat/c1")
})

test("no replies in the range says so and still lists the subscription", async () => {
  usage.days.mockResolvedValue([])
  await page()
  await screen.findByText("No replies yet")
  expect(screen.getByRole("button", { name: "Start a task" })).toBeTruthy()
  expect(screen.getByRole("button", { name: "Work" })).toBeTruthy()
})

test("an empty month with replies in the last 30 days offers that range", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 5, 2, 12) })
  usage.days.mockResolvedValue([{ ...row("ana", "work"), day: dayOf(Date.UTC(2026, 4, 20, 12)) }])
  await page()
  await screen.findByText("There are replies outside this period.")
  fireEvent.click(screen.getByRole("button", { name: "Show last 30 days" }))
  await screen.findByRole("button", { name: "Ana" })
  vi.useRealTimers()
})

test("with no AI connected and nothing on record, the way out is to connect one", async () => {
  usage.days.mockResolvedValue([])
  usage.accounts.mockResolvedValue([])
  await page()
  await screen.findByText("No AI is connected")
  fireEvent.click(screen.getByRole("button", { name: "Connect an AI" }))
  expect(screen.getByTestId("where").textContent).toBe("/settings/providers")
})

test("a connection list that fails claims nothing about the connection", async () => {
  usage.days.mockResolvedValue([])
  usage.accounts.mockRejectedValue(new Error("down"))
  await page()
  await screen.findByText("No replies yet")
  expect(screen.queryByText("No AI is connected")).toBeNull()
})

test("a days list that fails shows the failure with Try again", async () => {
  usage.days.mockRejectedValueOnce(new Error("down"))
  await page()
  await screen.findByText("Couldn't load usage right now.")
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  await screen.findByRole("button", { name: "Ana" })
})
