// Which chat the Conversa panel shows (plan 3.6): the one the person used last for this artifact, else the chat it came
// from, else none until they pick or start one. Starting one makes a chat with an agent and links it to the artifact.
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
  useEffect(() => setChosen(null), [artifact.id])

  const known = chats.kind === "ready" ? chats.data : []
  const exists = (id: string | null | undefined): id is string => !!id && known.some((c) => c.id === id)
  const last = used.kind === "ready" ? used.data.find((u) => exists(u.chatId))?.chatId : undefined
  const chatId = exists(chosen) ? chosen : exists(last) ? last : exists(artifact.chatId) ? artifact.chatId : null

  const pick = (id: string) => {
    setChosen(id)
    void engine.artifacts.useChat(artifact.id, id).catch(() => undefined) // remembered for next time; the panel works without it
  }
  /** A chat with the agent of the chat the artifact came from (else the first live agent), linked to the artifact. */
  const start = async () => {
    setFailed(false)
    try {
      const from = known.find((c) => c.id === artifact.chatId)?.agentIds[0]
      const live = agents.kind === "ready" ? agents.data.filter((a) => a.archivedAt === null) : []
      const agent = live.find((a) => a.id === from) ?? live[0]
      if (!agent) return setFailed(true)
      pick((await engine.agents.createChat({ id: agent.id, model: agent.model })).id)
    } catch {
      setFailed(true)
    }
  }
  return { chatId, chats: known, used: used.kind === "ready" ? used.data : [], pick, start, failed, ready: chats.kind === "ready" }
}
