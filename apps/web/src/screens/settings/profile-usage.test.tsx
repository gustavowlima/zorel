import { cleanup, fireEvent, render as mount, screen } from "@testing-library/react"
import type { WebProfile } from "@zorel/client"
import type { ReactElement } from "react"
import { MemoryRouter } from "react-router"
import { afterEach, expect, test } from "vitest"
import { ProfileUsage } from "./profile-usage"

afterEach(cleanup)
const render = (ui: ReactElement) => mount(ui, { wrapper: MemoryRouter })

const DAY = 86_400_000
const start = Date.UTC(2026, 0, 1)
const usage = (tokens: number[]): WebProfile["usage"] => ({
  tokens: tokens.reduce((a, b) => a + b, 0), replies: 4, estimatedCost: 0.5, unpricedTokens: 0,
  days: tokens.map((t, i) => ({ day: start + i * DAY, tokens: t })),
  peakTokens: Math.max(0, ...tokens), longestTurnMs: 1_549_000, longestStreak: 3, currentStreak: 1, activeDays: tokens.filter(Boolean).length
})

test("the profile shows its totals and the activity map switches view", () => {
  render(<ProfileUsage usage={usage([0, 2_000_000, 500_000, 0, 1_000_000])} />)
  expect(screen.getByText("Longest task").nextSibling?.textContent).toBe("25m 49s")
  expect(screen.getByText("Longest streak").nextSibling?.textContent).toBe("3 days")
  expect(screen.getByText("Current streak").nextSibling?.textContent).toBe("1 day")

  expect(screen.getByRole("img", { name: "Token activity: Daily" })).toBeTruthy()
  expect(screen.getByRole("radio", { name: "Daily" }).getAttribute("aria-checked")).toBe("true")
  fireEvent.click(screen.getByRole("radio", { name: "Cumulative" }))
  expect(screen.getByRole("img", { name: "Token activity: Cumulative" })).toBeTruthy()
  expect(screen.getByText("Everything used up to each day.")).toBeTruthy()
})

test("with no recorded use the map gives way to a note", () => {
  render(<ProfileUsage usage={usage([0, 0, 0])} />)
  expect(screen.queryByRole("radio", { name: "Daily" })).toBeNull()
  expect(screen.getByText(/appear here/)).toBeTruthy()
})

test("an older server that sends none of the new fields shows no NaN and no raw placeholder", () => {
  const old = { tokens: 1_000, replies: 2, estimatedCost: null, unpricedTokens: 0 } as unknown as WebProfile["usage"]
  const { container } = render(<ProfileUsage usage={old} />)
  expect(container.textContent).not.toMatch(/NaN|\{count\}/)
  expect(screen.getByText("Longest streak").nextSibling?.textContent).toBe("0 days")
})

test("with no use there is one note, no row of zeros", () => {
  render(<ProfileUsage usage={usage([0, 0])} />)
  expect(screen.getByText("No usage yet")).toBeTruthy()
  expect(screen.queryByText("Active days")).toBeNull()
})
