// Where an artifact lives, as a name: its project, else the channel it came from. Null when it has neither (the card says so).
import type { ArtifactMeta } from "@zorel/client"
import { useCallback } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"

export function usePlaces() {
  const chats = useResource(() => engine.workspaces.chats(), ["chats"]).state
  const projects = useResource(() => engine.workspaces.projects(), ["projects"]).state
  return useCallback(
    (a: Pick<ArtifactMeta, "chatId" | "projectId">): string | null => {
      const project = a.projectId && projects.kind === "ready" ? projects.data.find((p) => p.id === a.projectId)?.name : undefined
      const chat = a.chatId && chats.kind === "ready" ? chats.data.find((c) => c.id === a.chatId)?.title : undefined
      return project ?? chat ?? null
    },
    [chats, projects]
  )
}
