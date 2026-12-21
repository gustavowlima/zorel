import { Pill, Segmented } from "@zorel/ui"
import { useState, type ReactNode } from "react"
import { engine } from "../../../engine"
import type { McpServer } from "./types"
import { useResource } from "../../../state/resource"
import { m } from "./connector-messages"
import { isAdmin } from "./rules/team"

export interface ConnectorScope {
  /** This server is a team's: connectors are the team's or a person's own. On a desktop there is one person and no scope. */
  onTeam: boolean
  me: { id: string; role: string } | undefined
  /** New connectors are the person's own (a member's always; an admin's when they chose it). */
  personal: boolean
  /** The tabs above the list (All · Mine · The team's): they filter it and, for an admin, "The team's" is where new ones go to the team. Null on a desktop. */
  picker: ReactNode
  /** Is this connector in the tab chosen? */
  shows: (s: { ownerId: string | null }) => boolean
}

/** The list's tabs and whose a new connector will be. A member of a team can only add their own; an admin adds the team's while the team's tab is open; a desktop has no tabs. */
export function useConnectorScope(): ConnectorScope {
  const team = useResource(engine.settingsB.team)
  const [view, choose] = useState<"all" | "personal" | "team">("all")
  if (team.state.kind !== "ready") return { onTeam: false, me: undefined, personal: false, picker: null, shows: () => true }
  const { me } = team.state.data
  const personal = !isAdmin(me.role) || view !== "team"
  const picker = (
    // biome-ignore lint/a11y/useValidAriaRole: "tabs" is this component's own role variant, not an ARIA role
    <Segmented
      role="tabs"
      label={m("scopeLabel")}
      value={view}
      onChange={(id) => choose(id as "all" | "personal" | "team")}
      options={[{ id: "all", label: m("scopeAll") }, { id: "personal", label: m("scopePersonal") }, { id: "team", label: m("scopeTeam") }]}
    />
  )
  return { onTeam: true, me, personal, picker, shows: (s) => view === "all" || (view === "team") === (s.ownerId === null) }
}

/** Whose a connector is, next to its name (shown on a team only). */
export const ScopePill = ({ s }: { s: Pick<McpServer, "ownerId"> }) => <Pill tone="neutral">{s.ownerId === null ? m("pillTeam") : m("pillPersonal")}</Pill>
