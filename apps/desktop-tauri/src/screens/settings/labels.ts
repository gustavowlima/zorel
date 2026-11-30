// Usage-window labels and pace (GPUI zorel-model labels.rs windowLabel / windowMinutes / paceOf / toneOf): what a
// subscription's limit bar says. Ported here for the provider page; the usage screen has its own use of the same rules.
import { t } from "@zorel/i18n"

const NAMED = ["five_hour", "seven_day", "seven_day_opus", "seven_day_sonnet", "seven_day_oauth_apps"] as const
const LIMIT_ALERT = 0.8

/** "5-hour", "Weekly", "Gemini · 5-hour", "3-day"... */
export function windowLabel(id: string): string {
  if ((NAMED as readonly string[]).includes(id)) return t(`usage.windows.${id as (typeof NAMED)[number]}`)
  if (id.startsWith("model:")) return id.slice("model:".length)
  const colon = id.indexOf(":")
  if (colon > 0 && id.slice(0, colon).endsWith("m")) return `${id.slice(colon + 1)} · ${windowLabel(id.slice(0, colon))}`
  const minutes = id.endsWith("m") ? Number(id.slice(0, -1)) : NaN
  if (Number.isNaN(minutes)) return id
  return minutes % 1440 === 0 ? t("usage.windows.days", { count: minutes / 1440 }) : t("usage.windows.hours", { count: Math.round(minutes / 60) })
}

/** How long a window lasts in minutes (null for one scoped to a model). */
export function windowMinutes(id: string): number | null {
  if (id.startsWith("model:")) return null
  if (id === "five_hour") return 300
  if ((NAMED as readonly string[]).includes(id)) return 10_080
  const length = id.split(":")[0] ?? ""
  const minutes = length.endsWith("m") ? Number(length.slice(0, -1)) : NaN
  return Number.isNaN(minutes) ? null : minutes
}

export interface Pace {
  /** 0 to 1. */
  used: number
  /** When the burn so far would empty the window before it resets. */
  runsOutAt: number | null
}

export function paceOf(id: string, usedPercent: number, resetsAt: number | null, now: number): Pace {
  const used = usedPercent / 100
  const minutes = windowMinutes(id)
  if (minutes === null || resetsAt === null) return { used, runsOutAt: null }
  const length = minutes * 60_000
  const start = resetsAt - length
  const elapsed = Math.min(1, Math.max(0, (now - start) / length))
  const out = used > 0 && elapsed >= 0.1 ? start + (now - start) / used : null
  return { used, runsOutAt: out !== null && out < resetsAt ? out : null }
}

export type Tone = "ok" | "warning" | "critical"
export const toneOf = (pace: Pace): Tone => (pace.used >= 0.95 ? "critical" : pace.runsOutAt !== null || pace.used >= LIMIT_ALERT ? "warning" : "ok")

const KNOWN_PROVIDERS = ["claude-cli", "codex-cli", "gemini-cli", "opencode", "antigravity", "anthropic", "openai", "openrouter", "ollama", "lmstudio"] as const
/** "Claude Code", "OpenRouter"; an unknown provider keeps its id. */
export const providerLabel = (provider: string): string =>
  (KNOWN_PROVIDERS as readonly string[]).includes(provider) ? t(`model.providers.${provider as (typeof KNOWN_PROVIDERS)[number]}`) : provider
