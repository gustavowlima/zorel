// Labels the chat shares (crates/zorel-model labels.rs and crew.rs): a chat's title, a model's name, a failover move and
// a wait in words, and how a message names an agent. Pure, so they are tested without a window.
import { formatTime, locale, t, type MessageKey } from "@zorel/i18n"
import type { Agent, Chat, ChatStatus, ModelInfo, ProviderAccount, Switch } from "../types"

/** A chat's title; the default "New chat" (stored in either language) shows in the person's language. */
export const chatTitle = (chat: Pick<Chat, "title">): string => (["", "New chat", "Novo chat"].includes(chat.title) ? t("chat.untitled") : chat.title)

/** "claude-cli/opus" gives ["claude-cli", "opus"]. */
export const splitModel = (id: string): [string, string] => {
  const at = id.indexOf("/")
  return at < 0 ? [id, ""] : [id.slice(0, at), id.slice(at + 1)]
}

const KNOWN_PROVIDERS = ["claude-cli", "codex-cli", "gemini-cli", "opencode", "antigravity", "anthropic", "openai", "openrouter", "ollama", "lmstudio"]
/** "Claude Code", "OpenRouter"; an unknown provider keeps its id. */
export const providerLabel = (provider: string): string => (KNOWN_PROVIDERS.includes(provider) ? t(`model.providers.${provider}` as MessageKey) : provider)

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

/** A model's name: what the engine calls it, else read from the id ("claude-sonnet-5-5" gives "Sonnet 5.5"). */
export function modelName(id: string, models: ReadonlyArray<Pick<ModelInfo, "id" | "name">> = []): string {
  const known = models.find((model) => model.id === id)?.name
  if (known) return known
  const [provider, model] = splitModel(id)
  if (model === "default") return t("model.cliDefault")
  const parts = model.split("-")
  const family = parts[1]
  if (parts[0] === "claude" && family && ["opus", "sonnet", "haiku"].includes(family) && parts[2] && /^\d+$/.test(parts[2]) && parts[3] && /^\d/.test(parts[3]))
    return `${capitalize(family)} ${parts[2]}.${/^\d+/.exec(parts[3])![0]}`
  if (provider === "claude-cli" || provider === "codex-cli") return capitalize(model)
  return model
}

const ACCOUNT_PROVIDER: Record<string, string> = { "claude-cli": "claude", "codex-cli": "codex" }
/** A model on its account when the provider has several: "personal · Opus", else "Opus". */
function routeLabel(model: string, accountId: string | null, accounts: ReadonlyArray<ProviderAccount>, models: ReadonlyArray<ModelInfo>): string {
  const provider = ACCOUNT_PROVIDER[splitModel(model)[0]]
  const mine = provider ? accounts.filter((account) => account.provider === provider) : []
  const account = mine.find((a) => a.id === accountId) ?? mine.find((a) => a.isDefault)
  return account && mine.length > 1 ? `${account.label} · ${modelName(model, models)}` : modelName(model, models)
}

/** A failover move in words: "Opus hit its limit until 14:30, continuing with Codex". */
export function switchText(sw: Switch, accounts: ReadonlyArray<ProviderAccount> = [], models: ReadonlyArray<ModelInfo> = []): string {
  const why = sw.reason === "limit" ? t("failover.why.limit", { time: sw.until === null ? "?" : formatTime(sw.until) }) : t(`failover.why.${sw.reason}` as MessageKey)
  return t("failover.switched", {
    from: routeLabel(sw.fromModel, sw.fromAccountId, accounts, models),
    why,
    to: routeLabel(sw.toModel, sw.toAccountId, accounts, models)
  })
}

/** An agent's name in the person's list, or the assistant's when none is named. */
export const agentName = (agents: ReadonlyArray<Pick<Agent, "id" | "name">>, id: string | null | undefined): string => agents.find((a) => a.id === id)?.name ?? t("common.assistant")

/** "Leo waits for Iris" / "Leo waits for Iris and Nico". */
export const waitLabel = (wait: NonNullable<ChatStatus["waits"]>[number], agents: ReadonlyArray<Pick<Agent, "id" | "name">>): string =>
  t("status.waitsFor", { agent: agentName(agents, wait.agentId), other: joinNames(wait.on.map((id) => agentName(agents, id))) })

/** "A, B and C" in the person's language. */
export const joinNames = (names: ReadonlyArray<string>): string =>
  new Intl.ListFormat(locale(), { style: "long", type: "conjunction" }).format(names)

// ---------- how a message names an agent or a team (crew.rs) ----------

const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** An agent's handle: its name without accents, lowercased, runs of other characters as "-". */
export const handleOf = (name: string): string =>
  fold(name)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")

const stripCode = (text: string) => text.replace(/```[\s\S]*?(```|$)/g, "").replace(/`[^`]*`/g, "")

/** The "@handle"s a message names, in order, leaving out code in backticks. */
export function mentions(text: string): string[] {
  const out: string[] = []
  for (const match of stripCode(text).matchAll(/(?<![\p{L}\p{N}_.-])@([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)) out.push(match[1]!)
  return out
}

/** A chat holds 8 agents. */
export const CHAT_MEMBERS_MAX = 8

/** Who a message names that must join the chat first: callable agents (by handle) and teams' callable members, once each. */
export function toJoin(text: string, members: ReadonlyArray<string>, callable: ReadonlyArray<{ id: string; name: string }>, teams: ReadonlyArray<{ name: string; agentIds: ReadonlyArray<string> }>): string[] {
  const out: string[] = []
  for (const handle of mentions(text)) {
    const key = fold(handle)
    const agent = callable.find((a) => handleOf(a.name) === key)
    const team = agent ? undefined : teams.find((x) => handleOf(x.name) === key)
    const named = agent ? [agent.id] : (team?.agentIds ?? []).filter((id) => callable.some((a) => a.id === id))
    for (const id of named) if (!members.includes(id) && !out.includes(id)) out.push(id)
  }
  return out
}

/** The agents a chat can add from a message: teammates (not Zorel or the installer, not archived) of no project or this one. */
export const callableAgents = <A extends Pick<Agent, "builtin" | "archivedAt" | "projectId">>(agents: ReadonlyArray<A>, projectId: string | null): A[] =>
  agents.filter((a) => !a.builtin && a.archivedAt === null && (a.projectId === null || a.projectId === projectId))
