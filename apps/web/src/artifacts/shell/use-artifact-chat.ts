// Which chat the Conversa panel shows (plan 3.6): the one the person used last for this artifact, else the chat it came
// from, else none until they pick or start one. A new conversation is only a draft until the first message is sent:
// `create` makes the chat then (with an agent, linked to the artifact), so an unsent one never reaches the sidebar.
import type { ArtifactMeta } from "@zorel/client"
import { useEffect, useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"

export function useArtifactChat(artifact: ArtifactMeta) {
  const used = useResource(() => engine.artifacts.chats(artifact.id), ["artifacts"]).state
  const chats = useResource(() => engine.chats.list(), ["chats"]).state
  const agents = useResource(() => engine.chats.agents(), ["agents"]).state
  const [chosen, setChosen] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `artifact.id` is the trigger, not read inside: a different artifact forgets the pick.
  useEffect(() => setChosen(null), [artifact.id])

  const known = chats.kind === "ready" ? chats.data : []
  const exists = (id: string | null | undefined): id is string => !!id && known.some((c) => c.id === id)
  const last = used.kind === "ready" ? used.data.find((u) => exists(u.chatId))?.chatId : undefined
  const chatId = exists(chosen) ? chosen : exists(last) ? last : exists(artifact.chatId) ? artifact.chatId : null

  const pick = (id: string) => {
    setChosen(id)
    // biome-ignore lint/correctness/useHookAtTopLevel: `useChat` is an engine API call that records the chat for the artifact, not a React hook.
    void engine.artifacts.useChat(artifact.id, id).catch(() => undefined) // remembered for next time; the panel works without it
  }
  /** A chat with the agent of the chat the artifact came from (else the first live agent); null when none could be made. */
  const create = async (): Promise<string | null> => {
    setFailed(false)
    try {
      const from = known.find((c) => c.id === artifact.chatId)?.agentIds[0]
      const live = agents.kind === "ready" ? agents.data.filter((a) => a.archivedAt === null) : []
      const agent = live.find((a) => a.id === from) ?? live[0]
      if (!agent) return setFailed(true), null
      return (await engine.agents.createChat({ id: agent.id, model: agent.model })).id
    } catch {
      return setFailed(true), null
    }
  }
  return { chatId, chats: known, used: used.kind === "ready" ? used.data : [], pick, create, failed, ready: chats.kind === "ready" }
}
