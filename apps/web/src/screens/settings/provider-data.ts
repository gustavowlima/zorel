// The providers Settings lists (GPUI providers.rs): what each has here, and the line under its name. Pure rules; the
// page draws them.
import { formatTime, t } from "@zorel/i18n"
import type { Account, KeyInfo, ModelInfo } from "./types"

type ProviderId = "claude" | "chatgpt" | "openrouter" | "ollama" | "lmstudio" | "gemini" | "opencode" | "antigravity"

export interface Provider {
  id: ProviderId
  /** The logo's name. */
  mark: string
  /** Signs in with an official CLI (its accounts' provider). */
  account: "claude" | "codex" | "antigravity" | null
  key: string | null
  harnesses: readonly string[]
  keyUrl: string | null
  /** Its agent CLI, whose version Zorel follows, by the id the CLI list uses. */
  program: "claude" | "codex" | "antigravity" | "opencode" | null
  /** An agent CLI on this computer (signed in with its own command): there is no server to check. */
  cli: boolean
}

export const PROVIDERS: readonly Provider[] = [
  { id: "claude", mark: "claude", account: "claude", key: "ANTHROPIC_API_KEY", harnesses: ["claude-cli", "anthropic"], keyUrl: "https://console.anthropic.com/settings/keys", program: "claude", cli: false },
  { id: "chatgpt", mark: "codex", account: "codex", key: "OPENAI_API_KEY", harnesses: ["codex-cli", "openai"], keyUrl: "https://platform.openai.com/api-keys", program: "codex", cli: false },
  { id: "openrouter", mark: "openrouter", account: null, key: "OPENROUTER_API_KEY", harnesses: ["openrouter"], keyUrl: "https://openrouter.ai/keys", program: null, cli: false },
  { id: "ollama", mark: "ollama", account: null, key: null, harnesses: ["ollama"], keyUrl: null, program: null, cli: false },
  { id: "lmstudio", mark: "lmstudio", account: null, key: null, harnesses: ["lmstudio"], keyUrl: null, program: null, cli: false },
  { id: "gemini", mark: "gemini-cli", account: null, key: null, harnesses: ["gemini-cli"], keyUrl: null, program: null, cli: true },
  { id: "opencode", mark: "opencode", account: null, key: null, harnesses: ["opencode"], keyUrl: null, program: "opencode", cli: true },
  { id: "antigravity", mark: "antigravity", account: "antigravity", key: null, harnesses: ["antigravity"], keyUrl: null, program: "antigravity", cli: true }
]

export const PROVIDER_IDS: readonly ProviderId[] = PROVIDERS.map((p) => p.id)

/** The provider's page (its catalog id) for a provider the model picker names: by its id, its sign-in or its harness. */
export const providerPage = (provider: string): ProviderId | null =>
  PROVIDERS.find((p) => p.id === provider || p.account === provider || p.harnesses.includes(provider))?.id ?? null

/** A vendor with both a subscription (its CLI sign-in) and an API key: Claude and ChatGPT. */
export const hasSubscriptionAndKey = (p: Provider) => p.account !== null && p.key !== null

/** What a provider has here. */
export interface ProviderState {
  accounts: Account[]
  key: KeyInfo | null
  models: ModelInfo[]
  running: boolean
}

export function stateOf(provider: Provider, accounts: readonly Account[], keys: readonly KeyInfo[] | null, models: readonly ModelInfo[]): ProviderState {
  const mine = provider.account ? accounts.filter((a) => a.provider === provider.account) : []
  const key = provider.key ? (keys?.find((k) => k.name === provider.key) ?? null) : null
  const offered = models.filter((m) => provider.harnesses.includes(m.provider) && !m.id.endsWith("/…"))
  const running = provider.account === null && provider.key === null && offered.some((m) => m.available)
  return { accounts: mine, key, models: offered, running }
}

export const isConnected = (s: ProviderState) => s.accounts.some((a) => a.loggedIn) || (s.key?.set ?? false) || s.running

/** Its sign-in runs in a program that is not on this computer: install it first (a key works without it). */
export const needsProgram = (p: Provider, s: ProviderState) => p.account !== null && s.accounts.length > 0 && !s.accounts.some((a) => a.installed)

/** An agent CLI that is not on this computer: nothing to sign in to or list until it is installed. */
export const isMissing = (p: Provider, s: ProviderState) => !isConnected(s) && (needsProgram(p, s) || (p.cli && !s.accounts.some((a) => a.installed)))

/** One line under a provider's name: who is signed in, that a key is saved, or what is missing (a warning while a limit holds). */
export function summary(provider: Provider, s: ProviderState, now = Date.now()): { text: string; warn: boolean } {
  const limited = s.accounts.find((a) => a.limitedUntil !== null)
  if (limited) {
    const who = limited.identity ?? limited.label
    return { text: `${who} · ${t("failover.limitedUntil", { time: formatTime(limited.limitedUntil!, now) })}`, warn: true }
  }
  const signed = s.accounts.filter((a) => a.loggedIn)
  const first = signed[0]
  if (first) {
    const name = t(`providers.names.${provider.id}`)
    const who = first.identity && first.identity !== name ? first.identity : t("accounts.signedIn")
    return { text: signed.length > 1 ? t("providers.andMore", { name: who, count: signed.length - 1 }) : who, warn: false }
  }
  const cli = provider.cli && provider.account === null && provider.key === null
  const text = s.key?.set
    ? t("providers.keySaved")
    : s.running
      ? cli
        ? t("providers.installed")
        : t("providers.running")
      : provider.account
        ? t("accounts.signedOut")
        : provider.key
          ? t("providers.noKey")
          : cli
            ? t("providers.notInstalled")
            : t("providers.notRunning")
  return { text, warn: false }
}

/** The one-time code a device sign-in prints ("ABCD-1234"): four upper-case characters, a dash, four or five more. */
export function deviceCode(text: string): string | null {
  for (const word of text.split(/[^A-Za-z0-9-]/)) {
    const [first, last, ...rest] = word.split("-")
    if (first === undefined || last === undefined || rest.length > 0) continue
    const upper = /^[A-Z0-9]+$/
    if (first.length === 4 && (last.length === 4 || last.length === 5) && upper.test(first) && upper.test(last)) return word
  }
  return null
}

/** What a sign-in printed when it started: the page to open and, on a server, the CLI's own text. */
export interface LoginStart {
  url: string | null
  output: string | null
}
