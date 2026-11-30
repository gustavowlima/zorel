// Words for what the sidebar, Home and the inbox show about chats and agents (the GPUI labels.rs).
import { locale, t } from "@zorel/i18n"
import type { Agent, Chat, ChatStatus, ModelInfo } from "./types"

/** A chat's title; the default "New chat" (stored in either language) shows in the person's language. */
export function chatTitle(chat: Pick<Chat, "title">): string {
  return ["", "New chat", "Novo chat"].includes(chat.title) ? t("chat.untitled") : chat.title
}

/** An agent's name, or Zorel's when there is none (the chat's assistant). */
export const agentName = (agents: readonly Agent[], id: string | null | undefined): string =>
  agents.find((a) => a.id === id)?.name ?? t("app.name")

/** "Ana, Rex and Bia" in the person's language. */
const listOf = (items: readonly string[]): string => new Intl.ListFormat(locale(), { style: "long", type: "conjunction" }).format(items)

/** "Ana is working", "Ana waits for your OK", "Ana asks you something", "The last reply failed", or who waits for whom. */
export function statusLabel(status: ChatStatus, agents: readonly Agent[]): string {
  const agent = agentName(agents, status.agentId)
  const named = (ids: readonly string[]) => ids.map((id) => agentName(agents, id))
  switch (status.state) {
    case "running":
      return (status.agentIds?.length ?? 0) > 1 ? t("status.runningMany", { agents: listOf(named(status.agentIds ?? [])) }) : t("status.running", { agent })
    case "waiting":
      return status.label === "question" ? t("status.asking", { agent }) : t("status.waiting", { agent })
    case "failed":
      return t("status.failed")
    case "idle": {
      const wait = status.waits?.[0]
      return wait ? t("status.waitsFor", { agent: agentName(agents, wait.agentId), other: listOf(named(wait.on)) }) : ""
    }
  }
}

const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

/** A model's name: what the engine calls it today ("Opus 5.5"), else read from the id; API models keep their id. */
export function modelName(id: string, models: readonly ModelInfo[]): string {
  const known = models.find((m) => m.id === id)?.name
  if (known) return known
  const slash = id.indexOf("/")
  const [provider, model] = slash < 0 ? [id, ""] : [id.slice(0, slash), id.slice(slash + 1)]
  if (model === "default") return t("model.cliDefault")
  const [claude, family, major, minor] = model.split("-")
  if (claude === "claude" && ["opus", "sonnet", "haiku"].includes(family ?? "") && /^\d+$/.test(major ?? "") && /^\d/.test(minor ?? "")) {
    return `${capitalize(family!)} ${major}.${/^\d+/.exec(minor!)![0]}`
  }
  return provider === "claude-cli" || provider === "codex-cli" ? capitalize(model) : model
}

/** A chat's tooltip: "agent · model" (the first agent, "+N" for more), the model alone when no agent is named. */
export function chatDetail(chat: Chat, agents: readonly Agent[], models: readonly ModelInfo[]): string | undefined {
  const members = chat.agentIds.flatMap((id) => agents.filter((a) => a.id === id))
  const who = members.length === 0 ? undefined : members.length === 1 ? members[0]!.name : `${members[0]!.name} +${members.length - 1}`
  const model = modelName(chat.model, models)
  if (who && model) return t("nav.withModel", { agent: who, model })
  return who ?? (model || undefined)
}
