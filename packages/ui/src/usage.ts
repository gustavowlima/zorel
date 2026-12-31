// Usage's pure rules (ported from zorel-model's home::usage, labels.rs and the usage screen): what the numbers stand for.
// Cost is what the replies would cost at API prices; a provider with no known price reads as such, never as $0; a row whose
// agent, project or account is gone reads "Removed"; a subscription with a window at 80% or more of its limit, or
// rate-limited, is flagged. An agent's token budget is read against the pace of its budget period.
import { LIMIT_ALERT, type ModelInfo, type ProviderAccount, type UsageRow as UsageRowSchema } from "@zorel/contracts"
import { type BudgetPeriod, periodStart } from "@zorel/contracts/budget"
import { t, type MessageKey } from "@zorel/i18n"

export type UsageRow = typeof UsageRowSchema.Type
export { LIMIT_ALERT }

export const DAY = 86_400_000
/** What the numbers count, and over how long: this month, the last 7 or 30 days. */
export const RANGES = ["month", "7", "30"] as const
export type Range = (typeof RANGES)[number]
/** The providers in a fixed order: the order subscriptions are listed in. */
const HARNESSES = ["codex-cli", "claude-cli", "anthropic", "openai", "openrouter", "ollama", "lmstudio"] as const
/** The day chart draws this many models or agents; the rest are one "Others" line. */
export const LINES = 5

type AccountWindow = NonNullable<ProviderAccount["usage"]>["windows"][number]

// ---------- the known price ----------

/** The known prices of some replies added up. null when no reply has a known price: an unknown price is never $0. */
export function knownCost(costs: Iterable<number | null>): number | null {
  let sum: number | null = null
  for (const cost of costs) if (cost !== null) sum = (sum ?? 0) + cost
  return sum
}

/** What a row's agent, project or account reads as: its name while it exists, "Removed" once its id is gone, `none` when the row has no owner. */
export function owner(id: string | null, name: string | undefined, none: string, removed: string): string {
  if (id === null) return none
  return name ?? removed
}

/** A part of a whole, as a share (0 when the whole is nothing). */
export const share = (part: number, whole: number): number => (whole > 0 ? part / whole : 0)

export const tokensOf = (row: Pick<UsageRow, "inputTokens" | "outputTokens">): number => row.inputTokens + row.outputTokens

// ---------- the range ----------

/** The calendar day of `at` here, written as the engine writes a row's day: that date's UTC midnight. */
export function dayOf(at: number): number {
  const date = new Date(at)
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
}

/** The month `now` falls in, on this computer's calendar: the moment it starts (epoch ms) and how many days it has. */
export function monthOf(now: number): { start: number; days: number } {
  const date = new Date(now)
  const year = date.getFullYear()
  const month = date.getMonth()
  return { start: new Date(year, month, 1).getTime(), days: new Date(year, month + 1, 0).getDate() }
}

/** Where the range starts (epoch ms): the month's first day, or so many days back. */
export function startOf(range: Range, now: number): number {
  const days = Number(range)
  return Number.isNaN(days) ? monthOf(now).start : now - days * DAY
}

/** The replies of the range (the day the range starts in counts whole), of one agent when one is chosen. */
export function scoped(rows: readonly UsageRow[], since: number, agent: string | null): UsageRow[] {
  return rows.filter((r) => r.day >= dayOf(since) && (agent === null || r.agentId === agent))
}

/** The same stretch just before the range, to compare with: last month up to the same day, or as many days right before. */
export function previous(rows: readonly UsageRow[], range: Range, now: number, agent: string | null): UsageRow[] {
  const first = dayOf(startOf(range, now))
  const days = (dayOf(now) - first) / DAY + 1
  const from = range === "month" ? dayOf(monthOf(startOf(range, now) - 1).start) : first - days * DAY
  const end = Math.min(from + days * DAY, first)
  return rows.filter((r) => r.day >= from && r.day < end && (agent === null || r.agentId === agent))
}

// ---------- the budget period's pace ----------

/** A budget period as the pace reads it: where it starts (the budget's own calendar, see periodStart) and how many days it lasts. */
export interface PeriodSpan {
  start: number
  days: number
}
/** The days each period lasts (a month: its longest; the exact length comes from the calendar). */
const PERIOD_DAYS: Record<BudgetPeriod, number> = { day: 1, week: 7, month: 31 }

/** The span of the period holding `now`: the next period's start is read off the calendar, half a day past the nominal length. */
export function periodSpan(period: BudgetPeriod, now: number): PeriodSpan {
  const start = periodStart(period, now)
  const next = periodStart(period, start + PERIOD_DAYS[period] * DAY + DAY / 2)
  return { start, days: Math.round((next - start) / DAY) }
}

export interface PeriodPace {
  /** The period so far, as a share of the limit (above 1 once it is over). */
  used: number
  /** Where the period closes at the pace so far, as a share of the limit. */
  projected: number
  /** The day of the period (1-based) the limit is reached at this pace, when that is before the period ends and it isn't reached yet. */
  hitsOn: number | null
}

/** The pace crosses the limit (or already has): the warning colour. */
export const paceOver = (pace: PeriodPace): boolean => pace.projected > 1 || pace.used >= 1

/**
 * The pace of `tokens` used so far in the span against `limit`, at `now`. The pace is the tokens over the days elapsed (at
 * least one, so the first hours of a period don't read as a runaway pace) carried to the span's last day.
 */
export function periodPace(tokens: number, limit: number, now: number, span: PeriodSpan): PeriodPace {
  if (limit <= 0) return { used: 0, projected: 0, hitsOn: null }
  const elapsed = Math.max((now - span.start) / DAY, 1)
  const rate = tokens / elapsed
  const hit = tokens < limit && rate > 0 ? Math.floor(limit / rate) + 1 : null
  return { used: tokens / limit, projected: (rate * span.days) / limit, hitsOn: hit !== null && hit <= span.days ? hit : null }
}

// ---------- the breakdowns ----------

/** One row of a breakdown: the replies of one model, agent or project, and their totals. */
export interface Group {
  key: string
  label: string
  /** The latest day among its replies. */
  day: number
  /** The metric shown: cost or tokens, summed. */
  value: number
  /** The known prices summed; null when none of its replies has one. */
  cost: number | null
  tokens: number
  turns: number
  durationMs: number
}

/** Groups the replies by `key` (a key and its label), summing the metric and the tokens. Every group is kept: the shares are taken over all of them. */
export function groupBy(rows: readonly UsageRow[], key: (row: UsageRow) => [string, string], value: (row: UsageRow) => number): Group[] {
  const groups = new Map<string, Group>()
  for (const row of rows) {
    const [k, label] = key(row)
    const found = groups.get(k)
    if (found) {
      found.value += value(row)
      found.tokens += tokensOf(row)
      found.turns += row.turns
      found.durationMs += row.durationMs
      found.cost = knownCost([found.cost, row.cost])
      found.day = Math.max(found.day, row.day)
    } else groups.set(k, { key: k, label, day: row.day, value: value(row), cost: knownCost([row.cost]), tokens: tokensOf(row), turns: row.turns, durationMs: row.durationMs })
  }
  return [...groups.values()]
}

/** The groups in reading order: the biggest first, or for a day view the latest day first. Stable for equal values. */
export const ranked = (groups: Group[], byDay = false): Group[] => [...groups].sort((a, b) => (byDay ? b.day - a.day : b.value - a.value))

// ---------- subscriptions and their limit windows ----------

const windowsOfAccount = (account: ProviderAccount): readonly AccountWindow[] => account.usage?.windows ?? []

/** The fullest of some windows, 0..1 (0 with no reading). */
export const fullest = (windows: readonly AccountWindow[]): number => windows.reduce((most, w) => Math.max(most, w.usedPercent / 100), 0)

/** A subscription Usage flags: a window at 80% or more of its limit, or rate-limited now. */
export const flagged = (account: ProviderAccount): boolean => account.kind === "subscription" && (account.limitedUntil !== null || fullest(windowsOfAccount(account)) >= LIMIT_ALERT)

/** How long a window lasts in minutes (null for one scoped to a model). */
export function windowMinutes(id: string): number | null {
  if (id.startsWith("model:")) return null
  const named: Record<string, number> = { five_hour: 300, seven_day: 10_080, seven_day_opus: 10_080, seven_day_sonnet: 10_080, seven_day_oauth_apps: 10_080 }
  const hit = named[id]
  if (hit !== undefined) return hit
  const length = id.split(":")[0]!
  const minutes = length.endsWith("m") ? Number(length.slice(0, -1)) : Number.NaN
  return Number.isFinite(minutes) ? minutes : null
}

/** How a limit window is going: used (0..1) and, when the burn so far would empty it before it resets, roughly when. */
export interface Pace {
  used: number
  runsOutAt: number | null
  /** For sorting: above 1 when it runs out early (the earlier, the higher), else `used`. */
  risk: number
}

export function paceOf(id: string, usedPercent: number, resetsAt: number | null, now: number): Pace {
  const used = usedPercent / 100
  const minutes = windowMinutes(id)
  if (minutes === null || resetsAt === null) return { used, runsOutAt: null, risk: used }
  const length = minutes * 60_000
  const start = resetsAt - length
  const elapsed = Math.min(Math.max((now - start) / length, 0), 1)
  const out = used > 0 && elapsed >= 0.1 ? start + (now - start) / used : null
  const runsOutAt = out !== null && out < resetsAt ? out : null
  return { used, runsOutAt, risk: runsOutAt !== null ? 1 + (resetsAt - runsOutAt) / length : used }
}

/** One limit window as the page shows it: its id, percent used, reset time and pace. */
export interface LimitWindow {
  id: string
  usedPercent: number
  resetsAt: number | null
  pace: Pace
}

/** The limit windows of an account at `now`, each with its pace. */
export const windowsOf = (account: ProviderAccount, now: number): LimitWindow[] =>
  windowsOfAccount(account).map((w) => ({ id: w.id, usedPercent: w.usedPercent, resetsAt: w.resetsAt, pace: paceOf(w.id, w.usedPercent, w.resetsAt, now) }))

/** The fullest window of an account's (the one its line shows); undefined with no reading. */
export const headWindow = (windows: readonly LimitWindow[]): LimitWindow | undefined => windows.reduce<LimitWindow | undefined>((head, w) => (head === undefined || w.usedPercent > head.usedPercent ? w : head), undefined)

/** The subscription accounts, in the providers' fixed order (an unknown provider last, by its id). */
export function subscriptionsInOrder(accounts: readonly ProviderAccount[]): ProviderAccount[] {
  const rank = (provider: string) => {
    const at = (HARNESSES as readonly string[]).indexOf(provider)
    return at < 0 ? HARNESSES.length : at
  }
  return accounts.filter((a) => a.kind === "subscription").sort((a, b) => rank(a.provider) - rank(b.provider) || (a.provider < b.provider ? -1 : a.provider > b.provider ? 1 : 0))
}

/** Whose subscription a harness account is: the signed-in app's id names the product, the line names the company. */
export const company = (provider: string): string => (provider === "claude" ? "anthropic" : provider === "codex" ? "openai" : provider)

// ---------- labels ----------

const NAMED_WINDOWS = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet", "seven_day_oauth_apps"]

/** "5-hour", "Weekly", "Gemini · 5-hour", "3-day"… */
export function windowLabel(id: string): string {
  if (NAMED_WINDOWS.includes(id)) return t(`usage.windows.${id}` as MessageKey)
  if (id.startsWith("model:")) return id.slice("model:".length)
  const colon = id.indexOf(":")
  if (colon > 0 && id.slice(0, colon).endsWith("m")) return `${id.slice(colon + 1)} · ${windowLabel(id.slice(0, colon))}`
  const minutes = id.endsWith("m") ? Number(id.slice(0, -1)) : Number.NaN
  if (Number.isFinite(minutes)) return minutes % 1440 === 0 ? t("usage.windows.days", { count: minutes / 1440 }) : t("usage.windows.hours", { count: Math.round(minutes / 60) })
  return id
}

/** A window's name in two parts ("Weekly", "Claude"), when its label has them. */
export function windowParts(id: string): [string, string] {
  const name = windowLabel(id)
  const at = name.indexOf(" · ")
  return at < 0 ? [name, ""] : [name.slice(at + 3), name.slice(0, at)]
}

/** "claude-cli/opus" → ["claude-cli", "opus"]. */
export function splitModel(id: string): [string, string] {
  const at = id.indexOf("/")
  return at < 0 ? [id, ""] : [id.slice(0, at), id.slice(at + 1)]
}

const KNOWN_PROVIDERS = ["claude-cli", "codex-cli", "gemini-cli", "opencode", "antigravity", "anthropic", "openai", "openrouter", "ollama", "lmstudio"]

/** "Claude Code", "OpenRouter"; an unknown provider keeps its id. */
export const providerLabel = (provider: string): string => (KNOWN_PROVIDERS.includes(provider) ? t(`model.providers.${provider}` as MessageKey) : provider)

const capitalize = (text: string) => (text === "" ? "" : text[0]!.toUpperCase() + text.slice(1))

/** A model's name: what the engine calls it today ("Opus 5.5"), else read from the id ("claude-sonnet-5-5" → "Sonnet 5.5", "claude-cli/opus" → "Opus", "…/default" → "CLI default"); API models keep their id. */
export function modelName(id: string, models: readonly Pick<ModelInfo, "id" | "name">[]): string {
  const named = models.find((m) => m.id === id)?.name
  if (named) return named
  const [provider, model] = splitModel(id)
  if (model === "default") return t("model.cliDefault")
  const parts = model.split("-")
  const [claude, family, major, minor] = parts
  if (claude === "claude" && (family === "opus" || family === "sonnet" || family === "haiku") && major !== undefined && /^\d+$/.test(major) && minor !== undefined && /^\d/.test(minor)) {
    return `${capitalize(family)} ${major}.${/^\d+/.exec(minor)![0]}`
  }
  if (provider === "claude-cli" || provider === "codex-cli") return capitalize(model)
  return model
}
