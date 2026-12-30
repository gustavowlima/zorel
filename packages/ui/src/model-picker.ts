// The model picker's pure rules (ported from the GPUI picker and crates/zorel-model `labels.rs`): model names, the rail
// of accounts and providers, which entry a choice belongs to, and what a pick produces. Plain types: whatever
// `engine.composer.models()` and `.accounts()` return is assignable to them.
import { t, type MessageKey } from "@zorel/i18n"

const DEFAULT_MODEL = "claude-cli/sonnet"
const EFFORT_PROVIDERS = ["claude-cli", "codex-cli"] as const
export const EFFORTS = ["default", "low", "medium", "high", "max"] as const
export type EffortLevel = Exclude<(typeof EFFORTS)[number], "default">
const LOCAL = ["ollama", "lmstudio"]
const ACP = ["gemini-cli", "opencode", "antigravity"]
const KNOWN_PROVIDERS = ["claude-cli", "codex-cli", "gemini-cli", "opencode", "antigravity", "anthropic", "openai", "openrouter", "ollama", "lmstudio"]
const NOTED_FAMILIES = ["opus", "sonnet", "haiku", "fable", "default"]

export interface ModelInfoLike {
  id: string
  provider: string
  kind: "subscription" | "api"
  available: boolean
  name?: string | undefined
  note?: string | undefined
}

export interface AccountLike {
  id: string
  label: string
  provider: string
  isDefault: boolean
  loggedIn: boolean
  identity: string | null
  limitedUntil: number | null
  usage?: { windows: ReadonlyArray<{ id: string; usedPercent: number; resetsAt?: number | null | undefined }> } | null | undefined
}

/** What the picker shows and changes: the model, its account, the reasoning level, and whether it is the whole chat's. */
export interface ModelChoice {
  model: string
  accountId: string | null
  effort: EffortLevel | null
  /** The model is the whole chat's (true), or each agent answers with its own ("Automatic", false). */
  pinned: boolean
}

export const defaultChoice = (): ModelChoice => ({ model: DEFAULT_MODEL, accountId: null, effort: null, pinned: true })

/** An agent's own model, account and level (an agent's model is always its own, so it is pinned). */
export const choiceOfAgent = (agent: { model: string; accountId: string | null; effort: EffortLevel | null }): ModelChoice => ({
  model: agent.model,
  accountId: agent.accountId,
  effort: agent.effort,
  pinned: true
})

/** "claude-cli/opus" → ["claude-cli", "opus"]. */
export function splitModel(id: string): [string, string] {
  const at = id.indexOf("/")
  return at === -1 ? [id, ""] : [id.slice(0, at), id.slice(at + 1)]
}

/** "Claude Code", "OpenRouter"; an unknown provider keeps its id. */
export const providerLabel = (provider: string): string => (KNOWN_PROVIDERS.includes(provider) ? t(`model.providers.${provider}` as MessageKey) : provider)

const capitalize = (s: string): string => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

/**
 * A model's name: what the engine calls it today ("Opus 5.5"), else read from the id ("claude-sonnet-5-5" → "Sonnet 5.5",
 * "claude-cli/opus" → "Opus", ".../default" → "CLI default"); API models keep their id.
 */
export function modelName(id: string, models: readonly ModelInfoLike[]): string {
  const named = models.find((m) => m.id === id)?.name
  if (named) return named
  const [provider, model] = splitModel(id)
  if (model === "default") return t("model.cliDefault")
  const [claude, family, major, minor] = model.split("-")
  if (claude === "claude" && (family === "opus" || family === "sonnet" || family === "haiku") && major && /^\d+$/.test(major) && minor && /^\d/.test(minor)) {
    return `${capitalize(family)} ${major}.${/^\d+/.exec(minor)![0]}`
  }
  return provider === "claude-cli" || provider === "codex-cli" ? capitalize(model) : model
}

const VERSION = /\d+(?:\.\d+)*/
const newer = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true }) > 0

/** The newest model of each family ("Opus 5.6" over "Opus 5.5"), and the ones it replaced. A name with no version is always current. */
export function byAge(provider: string, ids: readonly string[], models: readonly ModelInfoLike[]): { current: string[]; older: string[] } {
  const read = ids.map((id) => {
    const name = modelName(`${provider}/${id}`, models)
    return { id, version: VERSION.exec(name)?.[0], family: name.replace(VERSION, "").replace(/[\s-]+/g, " ").trim().toLowerCase() }
  })
  const replaced = (m: (typeof read)[number]) => read.some((o) => o.family === m.family && o.version !== undefined && m.version !== undefined && newer(o.version, m.version))
  return { current: read.filter((m) => !replaced(m)).map((m) => m.id), older: read.filter(replaced).map((m) => m.id) }
}

/** A model's line under its name: the known families' notes (in the app's language), else what the engine says. */
export function noteOf(id: string, models: readonly ModelInfoLike[]): string | undefined {
  // "claude-sonnet-5-5" and "sonnet" are the same family.
  const [prefix, second] = splitModel(id)[1].split("-")
  const family = prefix === "claude" && second ? second : splitModel(id)[1]
  return NOTED_FAMILIES.includes(family) ? t(`model.notes.${family}` as MessageKey) : models.find((m) => m.id === id)?.note
}

/** A model id anyone can type (`provider/model`). */
export function validId(s: string): boolean {
  const at = s.indexOf("/")
  if (at === -1) return false
  const [p, m] = [s.slice(0, at), s.slice(at + 1)]
  return p !== "" && /^[a-z-]+$/.test(p) && m !== "" && !/\s/.test(m)
}

type EntryKind = "subscription" | "api" | "local" | "agent"

/** One button on the rail: a subscription account, an API provider, a local server or an agent CLI. */
export interface Entry {
  key: string
  provider: string
  label: string
  kind: EntryKind
  account: AccountLike | null
  /** The account's initial when a provider has several. */
  badge: string | null
  available: boolean
  /** The provider's models (the part after "provider/"). */
  models: string[]
}

/**
 * The rail, in the web's order: Claude and Codex accounts, then API providers (a twin of a subscription only when it has
 * a key; a local server only while running), then the agent CLIs that are installed.
 */
export function entries(accounts: readonly AccountLike[], models: readonly ModelInfoLike[]): Entry[] {
  const namesOf = (provider: string) => models.filter((m) => m.provider === provider && !m.id.endsWith("…")).map((m) => splitModel(m.id)[1])
  const available = (provider: string) => models.some((m) => m.provider === provider && m.available)
  const out: Entry[] = []
  for (const [provider, accountProvider] of [["claude-cli", "claude"], ["codex-cli", "codex"]] as const) {
    const mine = accounts.filter((a) => a.provider === accountProvider)
    const info = models.some((m) => m.provider === provider)
    if (mine.length === 0 && !info) continue
    if (mine.length === 0) {
      out.push({ key: provider, provider, label: providerLabel(provider), kind: "subscription", account: null, badge: null, available: available(provider), models: namesOf(provider) })
      continue
    }
    for (const a of mine) {
      out.push({
        key: a.id,
        provider,
        label: a.label,
        kind: "subscription",
        account: a,
        badge: mine.length > 1 ? (a.label.trim()[0] ?? "").toUpperCase() : null,
        available: a.loggedIn && a.limitedUntil === null,
        models: namesOf(provider)
      })
    }
  }
  const apis = [...new Set(models.filter((m) => m.kind === "api").map((m) => m.provider))]
  for (const provider of apis) {
    const up = available(provider)
    const twin = provider === "anthropic" ? "claude-cli" : provider === "openai" ? "codex-cli" : undefined
    if (!up && twin && out.some((e) => e.provider === twin)) continue
    if (!up && LOCAL.includes(provider)) continue
    out.push({ key: provider, provider, label: providerLabel(provider), kind: LOCAL.includes(provider) ? "local" : "api", account: null, badge: null, available: up, models: namesOf(provider) })
  }
  for (const provider of ACP.filter(available)) {
    out.push({ key: provider, provider, label: providerLabel(provider), kind: "agent", account: null, badge: null, available: true, models: namesOf(provider) })
  }
  return out
}

/** The entry a choice belongs to: its account, else the provider's default account, else the provider. */
export function entryOf(list: readonly Entry[], choice: ModelChoice): number | undefined {
  const provider = splitModel(choice.model)[0]
  const found = [
    list.findIndex((e) => e.provider === provider && e.account !== null && e.account.id === choice.accountId),
    list.findIndex((e) => e.provider === provider && e.account?.isDefault === true),
    list.findIndex((e) => e.provider === provider)
  ].find((i) => i !== -1)
  return found
}

/** What a pick of `model` on `entry` produces: the level is kept only where the provider takes one; a default account is not named. */
export function pick(entry: Entry, model: string, current: ModelChoice): ModelChoice {
  return {
    model: `${entry.provider}/${model}`,
    accountId: entry.account && !entry.account.isDefault ? entry.account.id : null,
    effort: providerTakesEffort(entry.provider) ? current.effort : null,
    pinned: true
  }
}

/** The button's text: "Automatic", else the model's name, and the account when its provider has several. */
export function triggerLabel(choice: ModelChoice, automatic: boolean, accounts: readonly AccountLike[], models: readonly ModelInfoLike[]): string {
  if (automatic && !choice.pinned) return t("model.automatic")
  const provider = splitModel(choice.model)[0]
  const all = entries(accounts, models)
  const several = all.filter((e) => e.provider === provider).length > 1
  const at = several ? entryOf(all, choice) : undefined
  const account = at === undefined ? undefined : all[at]?.label
  const name = account ? `${modelName(choice.model, models)} · ${account}` : modelName(choice.model, models)
  return choice.effort && takesEffort(choice) ? `${name} · ${t(`model.effortLevel.${choice.effort}`)}` : name
}

/** Whether the level shows for this choice: only providers that take one. */
export const providerTakesEffort = (provider: string): boolean => (EFFORT_PROVIDERS as readonly string[]).includes(provider)
export const takesEffort = (choice: ModelChoice): boolean => providerTakesEffort(splitModel(choice.model)[0])
