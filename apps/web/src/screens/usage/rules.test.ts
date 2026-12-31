import type { ProviderAccount } from "@zorel/client"
import { expect, test } from "vitest"
import { DAY, flagged, fullest, groupBy, headWindow, knownCost, modelName, dayOf, monthOf, owner, paceOf, periodPace, periodSpan, previous, ranked, scoped, share, splitModel, startOf, subscriptionsInOrder, windowLabel, windowMinutes, windowParts, windowsOf , type UsageRow } from "./rules"
import { agentRows, change, daysChart } from "./model"

const account = (kind: "subscription" | "api-key", used: number, limited: number | null = null, over: Partial<ProviderAccount> = {}): ProviderAccount => ({
  createdAt: 1, id: "acc-1", identity: null, installed: true, isDefault: false, kind, label: "Work", limitedUntil: limited, loggedIn: true, loggingIn: false, provider: "claude-cli",
  usage: { readAt: 2, windows: [{ id: "five_hour", resetsAt: null, usedPercent: used }] }, ...over
})

const reply = (model: string, day: number, cost: number | null, tokens: number): UsageRow => ({
  accountId: null, agentId: null, billing: "api", cachedTokens: 0, cost, day, durationMs: 1, inputTokens: tokens, model, outputTokens: 0, projectId: null, turns: 1
})

test("a subscription at eighty percent or rate-limited is flagged", () => {
  expect(flagged(account("subscription", 85))).toBe(true)
  expect(flagged(account("subscription", 79.9))).toBe(false)
  expect(flagged(account("subscription", 10, 1000))).toBe(true)
  expect(flagged(account("api-key", 95))).toBe(false)
  expect(fullest([])).toBe(0)
})

test("an unknown price is null and never zero", () => {
  expect(knownCost([null, null])).toBeNull()
  expect(knownCost([1.5, null, 2])).toBe(3.5)
})

test("a range is compared with the same stretch before it, never with days of its own", () => {
  const now = Date.UTC(2026, 11, 10, 12)
  const on = (month: number, day: number) => reply("m/x", Date.UTC(2026, month, day), 1, day)
  const rows = [on(9, 31), on(10, 1), on(10, 10), on(10, 11), on(11, 1), on(11, 10)]
  expect(previous(rows, "month", now, null).map((r) => r.inputTokens)).toEqual([1, 10])
  expect(previous([on(10, 25), on(11, 2), on(11, 3)], "7", now, null).map((r) => r.inputTokens)).toEqual([25, 2])
})

test("a change says its sign, and nothing when there was next to nothing before", () => {
  expect(change(150, 100)).toBe("+50%")
  expect(change(50, 100)).toBe("−50%")
  expect(change(5, 0)).toBeUndefined()
  expect(change(2000, 1)).toBeUndefined()
})

test("a missing owner reads removed and no owner reads none", () => {
  expect(owner("gone", undefined, "No agent", "Removed")).toBe("Removed")
  expect(owner("ana", "Ana", "No agent", "Removed")).toBe("Ana")
  expect(owner(null, undefined, "No agent", "Removed")).toBe("No agent")
  expect(share(1, 0)).toBe(0)
  expect(share(1, 4)).toBe(0.25)
})

test("every group is kept and ranked by its value", () => {
  const rows = [reply("claude-cli/sonnet", 1, 1, 10), reply("ollama/llama", 2, null, 30), reply("claude-cli/sonnet", 3, 2, 5), reply("openai/gpt", 1, 0.5, 1)]
  const groups = ranked(groupBy(rows, (r) => [r.model, r.model], (r) => r.inputTokens))
  expect(groups.map((g) => g.key)).toEqual(["ollama/llama", "claude-cli/sonnet", "openai/gpt"])
  expect(groups[0]?.cost).toBeNull()
  expect(groups[1]?.cost).toBe(3)
  expect(groups[1]?.tokens).toBe(15)
})

test("the day view lists the latest day first", () => {
  const rows = [reply("a", 1, 1, 1), reply("a", 5, 1, 1), reply("b", 3, 1, 1)]
  const days = ranked(groupBy(rows, (r) => [String(r.day), ""], () => 1), true)
  expect(days.map((g) => g.day)).toEqual([5, 3, 1])
})

// 2026-11-11 at noon here: day 11 of a 30-day month, 10.5 days elapsed.
const NOV_11_NOON = new Date(2026, 10, 11, 12).getTime()

test("a month starts on its first day here and knows its length", () => {
  const { start, days } = monthOf(NOV_11_NOON)
  expect(days).toBe(30)
  expect(start).toBe(new Date(2026, 10, 1).getTime())
  expect(monthOf(start)).toEqual({ start, days: 30 })
  expect(monthOf(new Date(2028, 1, 29).getTime()).days).toBe(29)
})

test("a range starts on its first day", () => {
  const now = 1_794_528_000_000 + 5 * 3_600_000
  expect(startOf("7", now)).toBe(now - 7 * DAY)
  const month = startOf("month", now)
  expect(month).toBe(monthOf(now).start)
})

test("a range keeps the days that end after it starts and one agent's when chosen", () => {
  const rows = [{ ...reply("a", 0, 1, 1), agentId: "ana" }, { ...reply("a", DAY, 1, 1), agentId: "bia" }, { ...reply("a", 2 * DAY, 1, 1), agentId: "ana" }]
  const at = (day: number, hour: number) => new Date(1970, 0, day, hour).getTime()
  expect(scoped(rows, at(2, 15), null).map((r) => r.day)).toEqual([DAY, 2 * DAY])
  expect(scoped(rows, at(1, 0), "ana").map((r) => r.day)).toEqual([0, 2 * DAY])
})

test("a budget period's span starts on the calendar's period and lasts its days (local time)", () => {
  const noon = new Date(2026, 10, 11, 12).getTime() // a Wednesday
  expect(periodSpan("day", noon)).toEqual({ start: new Date(2026, 10, 11).getTime(), days: 1 })
  expect(periodSpan("week", noon)).toEqual({ start: new Date(2026, 10, 9).getTime(), days: 7 }) // from the Monday
  expect(periodSpan("month", noon)).toEqual({ start: new Date(2026, 10, 1).getTime(), days: 30 })
})

test("the pace carries the period so far to its last day", () => {
  // 10.5 days, 1.05M tokens: 100k a day, 3M by the 30th; a 50M limit closes at 6%.
  const calm = periodPace(1_050_000, 50_000_000, NOV_11_NOON, monthOf(NOV_11_NOON))
  expect(calm.used).toBeCloseTo(0.021, 9)
  expect(calm.projected).toBeCloseTo(0.06, 9)
  expect(calm.hitsOn).toBeNull()
})

test("a pace that crosses the limit says the day it is reached", () => {
  // 100k a day against a 2M limit: reached during day 20, so on the 21st it is over.
  const fast = periodPace(1_050_000, 2_000_000, NOV_11_NOON, monthOf(NOV_11_NOON))
  expect(fast.projected).toBeGreaterThan(1)
  expect(fast.hitsOn).toBe(21)
  const past = periodPace(3_000_000, 2_000_000, NOV_11_NOON, monthOf(NOV_11_NOON))
  expect(past.hitsOn).toBeNull()
  expect(past.used).toBeGreaterThanOrEqual(1)
})

test("the first hours of a month count as one day and no limit reads nothing", () => {
  const { start } = monthOf(NOV_11_NOON)
  const span = monthOf(NOV_11_NOON)
  expect(periodPace(10_000, 1_000_000, start + 3_600_000, span).projected).toBeCloseTo(0.3, 9)
  expect(periodPace(5, 0, NOV_11_NOON, span).projected).toBe(0)
  expect(periodPace(0, 100, NOV_11_NOON, span).hitsOn).toBeNull()
})

test("a window's length comes from its id", () => {
  expect(windowMinutes("five_hour")).toBe(300)
  expect(windowMinutes("seven_day_opus")).toBe(10_080)
  expect(windowMinutes("90m")).toBe(90)
  expect(windowMinutes("300m:Gemini")).toBe(300)
  expect(windowMinutes("model:opus")).toBeNull()
})

test("a window that burns faster than it resets runs out early, and one barely started does not guess", () => {
  const now = 10 * 3_600_000
  // five_hour, 2.5 h in (half), 80% used: runs out at 3.125 h, before it resets.
  const resets = now + 2.5 * 3_600_000
  const fast = paceOf("five_hour", 80, resets, now)
  expect(fast.runsOutAt).not.toBeNull()
  expect(fast.risk).toBeGreaterThan(1)
  expect(paceOf("five_hour", 20, resets, now).runsOutAt).toBeNull()
  expect(paceOf("five_hour", 90, now + 4.9 * 3_600_000, now).runsOutAt).toBeNull()
  expect(paceOf("five_hour", 50, null, now).risk).toBe(0.5)
})

test("an account's windows come with their pace and the fullest one heads its line", () => {
  const a = account("subscription", 0, null, { usage: { readAt: 1, windows: [{ id: "five_hour", usedPercent: 21, resetsAt: null }, { id: "seven_day", usedPercent: 72, resetsAt: null }] } })
  const windows = windowsOf(a, 0)
  expect(windows.map((w) => w.pace.used)).toEqual([0.21, 0.72])
  expect(headWindow(windows)?.id).toBe("seven_day")
  expect(headWindow([])).toBeUndefined()
})

test("subscriptions come in the providers' order and api keys are left out", () => {
  const accounts = [account("subscription", 0, null, { id: "c", provider: "claude-cli" }), account("api-key", 0, null, { id: "k", provider: "anthropic" }), account("subscription", 0, null, { id: "x", provider: "codex-cli" }), account("subscription", 0, null, { id: "z", provider: "zzz" })]
  expect(subscriptionsInOrder(accounts).map((a) => a.id)).toEqual(["x", "c", "z"])
})

test("labels read the model and the window", () => {
  expect(splitModel("claude-cli/opus")).toEqual(["claude-cli", "opus"])
  expect(splitModel("lonely")).toEqual(["lonely", ""])
  expect(modelName("anthropic/claude-sonnet-5-5", [])).toBe("Sonnet 5.5")
  expect(modelName("claude-cli/opus", [])).toBe("Opus")
  expect(modelName("ollama/llama3.3", [])).toBe("llama3.3")
  expect(modelName("claude-cli/opus", [{ id: "claude-cli/opus", name: "Opus 5.5" }])).toBe("Opus 5.5")
  expect(windowLabel("five_hour")).toBe("5-hour")
  expect(windowLabel("seven_day")).toBe("Weekly")
  expect(windowLabel("4320m")).toBe("3-day")
  expect(windowLabel("300m")).toBe("5-hour")
  expect(windowLabel("300m:Gemini")).toBe("Gemini · 5-hour")
  expect(windowLabel("model:opus")).toBe("opus")
  expect(windowParts("seven_day_opus")).toEqual(["Opus", "Weekly"])
  expect(windowParts("five_hour")).toEqual(["5-hour", ""])
})

test("an agent's row follows the metric: its cost and share of the cost, or its tokens and share of them", () => {
  const rows = [{ ...reply("claude-cli/sonnet", 0, 3, 100), agentId: "ana" }, { ...reply("claude-cli/sonnet", 0, 1, 300), agentId: "bia" }, { ...reply("ollama/llama", 0, null, 100), agentId: "caio" }]
  const lookup = { agents: [], models: [], projects: [], modelOrder: [] }
  const of = (metric: "cost" | "tokens") => agentRows(rows, rows, metric, NOV_11_NOON, lookup).map((r) => [r.key, r.figure, r.small])
  expect(of("cost")).toEqual([["ana", "$3.00", "75% of the cost"], ["bia", "$1.00", "25% of the cost"], ["caio", "—", "no price known"]])
  expect(of("tokens")).toEqual([["bia", "300 tokens", "60% of the tokens"], ["ana", "100 tokens", "20% of the tokens"], ["caio", "100 tokens", "20% of the tokens"]])
})

test("at 11 at night today is still today: the day chart ends on this computer's date", () => {
  const night = new Date(2026, 11, 16, 23, 30).getTime()
  expect(dayOf(night)).toBe(Date.UTC(2026, 11, 16))
  const rows = [reply("claude-cli/sonnet", Date.UTC(2026, 11, 16), 0.06, 10)]
  const chart = daysChart(rows, startOf("month", night), night, true, "cost", { agents: [], models: [], projects: [], modelOrder: [] })
  expect(chart.labels).toHaveLength(16)
  expect(chart.series[0]?.values.at(-1)).toBe(0.06)
})
