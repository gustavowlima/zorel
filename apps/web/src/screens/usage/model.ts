// What Usage draws, worked out from the engine's lists (kept apart from the components so the page's rules are tested
// without a screen): the metric, the day chart's lines, the agents' rows with their month pace, the account history.
import type { Agent, BudgetPeriod, ModelInfo, Project, ProviderAccount, UsageSample } from "@zorel/client"
import { formatCompact, formatCost, formatPercent, t } from "@zorel/i18n"
import { hueColor, niceTop, type ChartSeries } from "@zorel/ui"
import { PERIOD_WORD } from "../agents/budget-period"
import { dayMonthUtc } from "./format"
import { DAY, dayOf, groupBy, LINES, modelName, owner, paceOver, periodPace, periodSpan, type PeriodPace, providerLabel, ranked, scoped, share, splitModel, tokensOf, windowLabel, type LimitWindow, type UsageRow } from "./rules"

export type Metric = "cost" | "tokens"

/** One of the most expensive replies (GET /api/usage/top). */
export interface TopTurn {
  turnId: string
  chatId: string
  chatTitle: string
  agentId: string | null
  model: string
  accountId: string | null
  inputTokens: number
  outputTokens: number
  cost: number
  billing: "api" | "subscription" | "local"
  at: number
}

/** What names things on the page. */
export interface Lookup {
  agents: readonly Agent[]
  models: readonly ModelInfo[]
  projects: readonly Project[]
  /** Every model of the range, the most used first: a model's place gives it one colour in every chart, whatever the filter. */
  modelOrder: readonly string[]
}

export const lookupOf = (data: Pick<Lookup, "agents" | "models" | "projects">, rows: readonly UsageRow[]): Lookup => ({
  agents: data.agents, models: data.models, projects: data.projects,
  modelOrder: ranked(groupBy(rows, (r) => [r.model, r.model], tokensOf)).map((g) => g.key)
})

/** The metric of a reply: its known cost (an unknown price counts as nothing in a sum), or its tokens. */
export const metricValue = (metric: Metric, row: UsageRow): number => (metric === "cost" ? (row.cost ?? 0) : tokensOf(row))

export const showMetric = (metric: Metric, value: number): string => (metric === "cost" ? formatCost(value) : formatCompact(value))

/** A value, or "—" when it is cost and nothing in it has a known price (an unknown price is never $0). */
export const showOrUnpriced = (metric: Metric, value: number, known: number | null): string => (metric === "cost" && known === null ? "—" : showMetric(metric, value))

/** How much a figure moved since the period before ("+12%"); undefined with nothing to compare, or too little to mean anything. */
export function change(now: number, before: number): string | undefined {
  if (!(before > 0)) return undefined
  const share = now / before - 1
  if (share > 9.99) return undefined // from next to nothing: the percent says nothing
  return `${share > 0 ? "+" : share < 0 ? "−" : ""}${formatPercent(Math.abs(share))}`
}

/** The seven chart series colours, in order. */
export const seriesColor = (n: number): string => `var(--color-series-${(n % 7) + 1})`

// shortcut: from the eighth model on a colour comes back; the legend and the table still name each one.
export const modelColor = (lookup: Lookup, model: string): string => seriesColor(Math.max(0, lookup.modelOrder.indexOf(model)))

export const agentOf = (agents: readonly Agent[], id: string | null): Agent | undefined => (id === null ? undefined : agents.find((a) => a.id === id))

/** An agent's place in the agents' order, which gives it a hue when it chose none. */
export const agentPosition = (agents: readonly Agent[], id: string | null): number => Math.max(0, agents.findIndex((a) => a.id === id))

/** An agent's hue as a CSS colour (the dim tone for no agent or a removed one). */
export function agentColor(agents: readonly Agent[], id: string | null): string {
  const agent = agentOf(agents, id)
  return agent ? hueColor(agent.color, agentPosition(agents, agent.id)) : "var(--color-text-dim)"
}

/** What an agent reads as in a list: its name, "No agent" or "Removed". */
export const agentLabel = (agents: readonly Agent[], id: string | null): string => owner(id, agentOf(agents, id)?.name, t("usage.noAgent"), t("usage.removed"))

/** A reply's line in the day chart, with its name: its model, or its agent ("No agent", "Removed"). */
function stackKey(row: UsageRow, byModel: boolean, lookup: Lookup): [string, string] {
  if (byModel) return [row.model, modelName(row.model, lookup.models)]
  return [row.agentId ?? "", agentLabel(lookup.agents, row.agentId)]
}

/** The day chart's lines: (key, name, colour) of the biggest few by the metric. By agent, each in its hue; by model, each in its own. */
export function stacks(rows: readonly UsageRow[], byModel: boolean, metric: Metric, lookup: Lookup): Array<{ key: string; name: string; color: string }> {
  const groups = ranked(groupBy(rows, (r) => stackKey(r, byModel, lookup), (r) => metricValue(metric, r)))
  return groups.slice(0, LINES).map((g) => ({ key: g.key, name: g.label, color: byModel ? modelColor(lookup, g.key) : agentColor(lookup.agents, g.key === "" ? null : g.key) }))
}

interface DaysChart {
  labels: string[]
  series: ChartSeries[]
  top: number
  /** The column of today. */
  mark: number
}

/** The days of the range as lines: one per model (or agent) of the biggest few and one for the rest, a column per day from the range's first to today (named "Today"). */
export function daysChart(rows: readonly UsageRow[], since: number, now: number, byModel: boolean, metric: Metric, lookup: Lookup): DaysChart {
  const first = dayOf(since)
  const days = Math.max(1, (dayOf(now) - first) / DAY + 1)
  const lines = stacks(rows, byModel, metric, lookup)
  const series: ChartSeries[] = lines.map((l) => ({ name: l.name, color: l.color, values: new Array<number>(days).fill(0) }))
  const others = new Array<number>(days).fill(0)
  for (const row of rows) {
    const i = Math.round((row.day - first) / DAY)
    if (i < 0 || i >= days) continue
    const at = lines.findIndex((l) => l.key === stackKey(row, byModel, lookup)[0])
    if (at >= 0) series[at]!.values[i]! += metricValue(metric, row)
    else others[i]! += metricValue(metric, row)
  }
  if (others.some((v) => v > 0)) series.push({ name: t("usage.others"), color: "var(--color-border-strong)", values: others })
  const peak = Math.max(0, ...series.flatMap((s) => s.values))
  const labels = Array.from({ length: days }, (_, i) => (i + 1 === days ? t("usage.today") : dayMonthUtc(first + i * DAY + DAY / 2)))
  return { labels, series, top: niceTop(peak), mark: days - 1 }
}

/** How many days ahead the total's chart looks. */
export const AHEAD = 7

/** Where a running total leads if the coming days are like the finished ones (today is still open): the average day, and one standard
 *  deviation either way, which grows with the root of the days. Undefined with too little to say. */
export function forecast(daily: readonly number[], ahead = AHEAD): { mid: number[]; low: number[]; high: number[] } | undefined {
  const done = daily.slice(0, -1)
  const total = daily.reduce((a, b) => a + b, 0)
  if (done.length < 3 || total <= 0) return undefined
  const mean = done.reduce((a, b) => a + b, 0) / done.length
  const spread = Math.sqrt(done.reduce((sum, v) => sum + (v - mean) ** 2, 0) / done.length)
  const days = Array.from({ length: ahead + 1 }, (_, i) => i)
  const mid = days.map((i) => total + mean * i)
  return { mid, low: mid.map((v, i) => Math.max(total, v - spread * Math.sqrt(i))), high: mid.map((v, i) => v + spread * Math.sqrt(i)) }
}

/** The range's total growing day by day, and the days ahead. */
export function totalChart(rows: readonly UsageRow[], since: number, now: number, metric: Metric) {
  const first = dayOf(since)
  const daily = new Array<number>(Math.max(1, (dayOf(now) - first) / DAY + 1)).fill(0)
  for (const row of rows) {
    const i = Math.round((row.day - first) / DAY)
    if (i >= 0 && i < daily.length) daily[i]! += metricValue(metric, row)
  }
  let sum = 0
  const past = daily.map((v) => (sum += v))
  const from = past.length - 1
  const next = forecast(daily)
  const values = [...past, ...(next?.mid.slice(1) ?? [])]
  const labels = values.map((_, i) => (i === from ? t("usage.today") : dayMonthUtc(first + i * DAY + DAY / 2)))
  return { labels, values, mark: from, top: niceTop(Math.max(...(next?.high ?? past))), forecast: next && { from, low: next.low, high: next.high }, more: next ? next.mid[AHEAD]! - sum : null }
}

/** One row of "By agent": who, and where its budget period is going against its token budget. */
export interface AgentRow {
  key: string
  label: string
  agent: Agent | undefined
  /** The agent's id when the row filters the page to it (a removed or absent agent has none). */
  pick: string | null
  /** What a row without a limit says it is (harness, model, replies), else the pace's words. */
  sub: string
  /** The figure on the right and the small line under it: in the page's metric, or in tokens against a limit (limits are in tokens). */
  figure: string
  small: string
  warn: boolean
  limit: number | null
  /** The meter: against the limit with the pace, or this agent's share of the range. */
  meter: { kind: "limit"; used: number; pace: number } | { kind: "share"; share: number }
}

/** The agents of the range, biggest first, each with its budget period's pace against its token budget (an agent without one shows its share of the range's cost or tokens). */
export function agentRows(rows: readonly UsageRow[], all: readonly UsageRow[], metric: Metric, now: number, lookup: Lookup): AgentRow[] {
  const groups = ranked(groupBy(rows, (r) => stackKey(r, false, lookup), (r) => metricValue(metric, r)))
  const total = groups.reduce((sum, g) => sum + g.value, 0)
  const inTokens = (n: number) => `${formatCompact(n)} ${t("usage.tokens").toLowerCase()}`
  return groups.map((g) => {
    const agent = agentOf(lookup.agents, g.key === "" ? null : g.key)
    const replies = rows.filter((r) => (r.agentId ?? "") === g.key).reduce((sum, r) => sum + r.turns, 0)
    const replyCount = t("usage.turnCount", { count: replies })
    const limit = agent?.tokenBudget && agent.tokenBudget > 0 ? agent.tokenBudget : null
    const base = { key: g.key === "" ? "none" : g.key, label: g.label, agent, pick: agent?.id ?? null, limit }
    const period: BudgetPeriod = agent?.budgetPeriod ?? "month"
    if (limit !== null) {
      const span = periodSpan(period, now)
      const spent = scoped(all, span.start, g.key).reduce((sum, r) => sum + tokensOf(r), 0)
      const pace = periodPace(spent, limit, now, span)
      return { ...base, sub: paceNote(pace, span.start, period), figure: inTokens(spent), small: t("usage.ofLimit", { limit: formatCompact(limit), period: t(PERIOD_WORD[period]), share: formatPercent(pace.used) }), warn: paceOver(pace), meter: { kind: "limit" as const, used: pace.used, pace: pace.projected } }
    }
    const portion = share(g.value, total)
    const priced = metric === "tokens" || g.cost !== null
    const detail = agent ? `${providerLabel(splitModel(agent.model)[0])} · ${modelName(agent.model, lookup.models)} · ${replyCount}` : replyCount
    return { ...base, sub: detail, figure: metric === "cost" ? showOrUnpriced(metric, g.value, g.cost) : inTokens(g.tokens), small: priced ? t(metric === "cost" ? "usage.shareOfCost" : "usage.shareOfTokens", { share: formatPercent(portion) }) : t("usage.unpriced"), warn: false, meter: { kind: "share" as const, share: portion } }
  })
}

/** What the pace says: over the limit, the day it is hit, or where the period closes. */
function paceNote(pace: PeriodPace, spanStart: number, period: BudgetPeriod): string {
  if (pace.used >= 1) return t("usage.overLimit", { period: t(PERIOD_WORD[period]) })
  if (pace.hitsOn !== null) return t("usage.paceHits", { date: dayMonthUtc(dayOf(spanStart) + (pace.hitsOn - 0.5) * DAY) })
  return t("usage.paceCloses", { share: formatPercent(pace.projected) })
}

/** The hero's context line: every reply through one provider, or each provider's share, and the subscription note. */
export function contextLine(rows: readonly UsageRow[], metric: Metric, total: number): string {
  const providers = new Map<string, number>()
  for (const r of rows) {
    const provider = splitModel(r.model)[0]
    providers.set(provider, (providers.get(provider) ?? 0) + metricValue(metric, r))
  }
  const sorted = [...providers].sort((a, b) => b[1] - a[1])
  let line = sorted.length === 1 ? t("usage.allFrom", { provider: providerLabel(sorted[0]![0]) }) : sorted.map(([p, v]) => `${providerLabel(p)} ${formatPercent(share(v, total))}`).join(" · ")
  if (metric === "cost" && rows.some((r) => r.billing === "subscription")) line = `${line}. ${t("usage.subscriptionNote")}`
  return line
}

/** An account's last day: one straight line per window, from the engine's readings (every 5 minutes) to now. Only readings that saw this account's windows (older ones predate them: no false zeros); null with no reading. */
export function limitHistory(account: ProviderAccount, windows: readonly LimitWindow[], history: readonly UsageSample[], now: number, clock: (at: number) => string): { labels: string[]; series: ChartSeries[] } | null {
  const samples = history.filter((s) => now - s.at <= DAY && s.limits?.some((l) => l.account === account.id))
  if (samples.length === 0 || windows.length === 0) return null
  const times = [...samples.map((s) => s.at), now]
  // Every other series first, so neighbouring windows read apart.
  const ORDER = [0, 3, 2, 4, 1]
  const series = windows.map((w, n) => ({
    name: windowLabel(w.id),
    color: seriesColor(ORDER[n % ORDER.length]!),
    values: [...samples.map((s) => s.limits?.find((l) => l.account === account.id && l.window === w.id)?.used ?? 0), w.usedPercent]
  }))
  return { labels: times.map(clock), series }
}
