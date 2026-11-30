// What the agents screens read besides the agents: the models and accounts a model is picked from, and the live status
// of every chat (what each agent is doing now).
import type { ChatStatus } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import type { ModelInfo, ProviderAccount } from "./types.ts"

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
export const modelLabel = (id: string, models: readonly ModelInfo[]): string => `${providerLabel(id)} · ${models.find((m) => m.id === id)?.name ?? id.split("/").slice(1).join("/")}`
