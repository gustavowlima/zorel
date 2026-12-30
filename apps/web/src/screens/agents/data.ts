// What the agents screens read besides the agents: the models and accounts a model is picked from, and the live status
// of every chat (what each agent is doing now).
import type { ChatStatus } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { modelName } from "../../shell/labels"
import { directChat } from "./rules"
import type { Agent, Chat, ModelInfo, ProviderAccount } from "./types"

export type { ChatStatus }
export interface ModelCatalog {
  models: ModelInfo[]
  accounts: ProviderAccount[]
}

/** The models and accounts, read once per visit (the engine announces no change to them). */
export const useModelCatalog = () =>
  useResource<ModelCatalog>(async () => {
    const [models, accounts] = await Promise.all([engine.agents.models(), engine.agents.accounts()])
    return { models: [...models], accounts: [...accounts] }
  })

/** The status of every chat that is not idle, live: waiting on you, working, failed. */
export function useStatuses(): ChatStatus[] {
  const [byChat, setByChat] = useState<Map<string, ChatStatus>>(new Map())
  useEffect(() => {
    const stop = engine.agents.statuses((status) =>
      setByChat((current) => {
        const next = new Map(current)
        if (status.state === "idle") next.delete(status.chatId)
        else next.set(status.chatId, status)
        return next
      })
    )
    return stop
  }, [])
  return [...byChat.values()]
}

const PROVIDERS: Record<string, MessageKey> = {
  "claude-cli": "model.providers.claude-cli",
  "codex-cli": "model.providers.codex-cli",
  "gemini-cli": "model.providers.gemini-cli",
  opencode: "model.providers.opencode",
  antigravity: "model.providers.antigravity",
  anthropic: "model.providers.anthropic",
  openai: "model.providers.openai",
  openrouter: "model.providers.openrouter",
  ollama: "model.providers.ollama",
  lmstudio: "model.providers.lmstudio"
}

/** The provider part of a model id, as the catalog names it (the id itself for one it doesn't know). */
export const providerLabel = (id: string): string => {
  const provider = id.split("/")[0] ?? id
  const key = PROVIDERS[provider]
  return key ? t(key) : provider
}

/** "Claude Code · Sonnet": what a model is called in a list. */
export const modelLabel = (id: string, models: readonly ModelInfo[]): string => `${providerLabel(id)} · ${modelName(id, models)}`

/** Puts an agent in a project's crew (spec 041: an agent works only where it was added), after the ones there. */
export async function placeInProject(projectId: string, agentId: string): Promise<boolean> {
  const project = (await engine.projects.list()).find((p) => p.id === projectId)
  if (!project) return false
  if (!project.agentIds.includes(agentId)) await engine.projects.update(projectId, { agentIds: [...project.agentIds, agentId] })
  return true
}

/** Adds an agent to a channel's members (spec 041), after the ones there; a full channel (8) is left as it is. */
export async function placeInChat(chatId: string, agentId: string): Promise<boolean> {
  const chat = (await engine.agents.chats()).find((c) => c.id === chatId)
  if (!chat) return false
  if (chat.agentIds.includes(agentId)) return true
  if (chat.agentIds.length >= 8) return false
  await engine.panels.setTeam(chatId, [...chat.agentIds, agentId])
  return true
}

/** The chat "Chat with" opens: the one it continues, else a new one. */
export async function openTalk(chats: readonly Chat[], agent: Agent): Promise<string> {
  return (directChat(chats, agent) ?? (await engine.agents.createChat(agent))).id
}
