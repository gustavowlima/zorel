// Who the ids on an artifact are: agents by id, and people on a team server. A person this computer cannot name reads as
// "Person" (a local engine has no team), never as a raw id.
import { useCallback } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { teamOnce } from "./team"
import { m } from "./messages"

export interface Who {
  id: string
  name: string
  color: string | null
}

export function useWho() {
  const { state } = useResource(async () => {
    const [agents, team] = await Promise.all([engine.panels.agents(), teamOnce()])
    return {
      agents: agents.map((a): Who => ({ id: a.id, name: a.name, color: a.color ?? null })),
      people: team?.members.map((p): Who => ({ id: p.userId, name: p.name, color: null })) ?? []
    }
  }, ["agents"])
  const data = state.kind === "ready" ? state.data : { agents: [], people: [] }
  const find = useCallback(
    (kind: "person" | "agent", id: string): Who => (kind === "agent" ? data.agents : data.people).find((w) => w.id === id) ?? { id, name: kind === "agent" ? m("unknownAgent") : m("unknownPerson"), color: null },
    [data]
  )
  return { ...data, find }
}
