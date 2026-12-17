// The lists around a chat: its record, the agents, the chats' titles (for task chips), models, accounts, memories and the
// teams a message can call. Each reloads when the engine says its list changed.
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import type { Agent, Chat, Memory, ModelInfo, ProviderAccount } from "./types"

export type Team = Awaited<ReturnType<typeof engine.agents.teams>>[number]
const none: never[] = []
const readyOr = <T,>(state: { kind: string; data?: T }, fallback: T): T => (state.kind === "ready" ? (state.data as T) : fallback)

interface ChatData {
  chats: ReadonlyArray<Chat>
  agents: ReadonlyArray<Agent>
  memories: ReadonlyArray<Memory>
  models: ReadonlyArray<ModelInfo>
  accounts: ReadonlyArray<ProviderAccount>
  teams: ReadonlyArray<Team>
  /** The chats list answered (until then the chat is not known to be missing). */
  loaded: boolean
  failed: string | undefined
}

export function useChatData(): ChatData {
  const chats = useResource(() => engine.chats.list(), ["chats"]).state
  const agents = useResource(() => engine.chats.agents(), ["agents"]).state
  const memories = useResource(() => engine.chats.memories(), ["memories"]).state
  const models = useResource(() => engine.chats.models()).state
  const accounts = useResource(() => engine.chats.accounts()).state
  const teams = useResource(() => engine.agents.teams(), ["teams"]).state
  return {
    chats: readyOr(chats, none),
    agents: readyOr(agents, none),
    memories: readyOr(memories, none),
    models: readyOr(models, none),
    accounts: readyOr(accounts, none),
    teams: readyOr(teams, none),
    loaded: chats.kind === "ready" && agents.kind === "ready",
    failed: chats.kind === "failed" ? chats.message : agents.kind === "failed" ? agents.message : undefined
  }
}
