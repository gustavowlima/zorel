// "Used by": which agents see a skill (ported from agents/used_by.rs): the badge a list row shows, and the field of the
// editors: everyone, or a pick of agents (ticked ones first, as they were when the field opened). A removed or archived
// agent stays listed so it can be unticked; the engine refuses it.
import { t } from "@zorel/i18n"
import { AgentFace, Segmented, Switch, SettingRow, SearchField } from "@zorel/ui"
import { useMemo, useState } from "react"
import { gone, isTeammate, toggleMember, usedBy, usedByLabel } from "../../agents/rules"
import type { Agent } from "./types"
import { RowCard } from "../parts.tsx"
import { Badge, ErrorLine, FieldBlock, Muted, RowTitle } from "./ui"

/** Past this many agents the picker gets a search field. */
const SEARCH_FROM = 8

/** The badge a list row shows for a skill's agents ("All agents", "No agent", "Only X", "X +N"). */
export function UsedByBadge({ ids, team }: { ids: readonly string[]; team: readonly Agent[] }) {
  const reach = usedBy(ids, team)
  const label = usedByLabel(reach)
  const text = t(label.key, label.vars)
  return (
    <Badge data-danger={reach.kind === "none" || undefined} title={reach.kind === "some" ? reach.names.join(", ") : undefined}>
      {text}
    </Badge>
  )
}

interface UsedByState {
  all: boolean
  ids: string[]
  /** Whether it can be saved: everyone, or a pick with agents in it, none removed or archived. */
  valid: boolean
  /** What the skill is saved with: nobody (everyone) or these agents. */
  value: string[]
  /** Whether the value differs from what the skill had. */
  changed: boolean
  setAll: (all: boolean) => void
  toggle: (id: string, on: boolean) => void
  first: readonly string[]
}

/** The field's state, starting from the agents the skill has (none: everyone). */
export function useUsedBy(initial: readonly string[], team: readonly Agent[]): UsedByState {
  const [all, setAll] = useState(initial.length === 0)
  const [ids, setIds] = useState<string[]>([...initial])
  const first = useMemo(() => [...initial], [initial])
  const value = all ? [] : ids
  const sorted = (list: readonly string[]) => [...list].sort().join("\n")
  return {
    all,
    ids,
    first,
    value,
    valid: all || (ids.length > 0 && gone(ids, team).length === 0),
    changed: sorted(value) !== sorted(initial),
    setAll,
    toggle: (id, on) => setIds((current) => toggleMember(current, id, on))
  }
}

interface AgentRow {
  id: string
  /** None: an agent that was removed. */
  agent: Agent | undefined
  position: number
}

/** The agents as rows with a switch each. `note`: a warning under a row (by default, the agent's title). */
export function AgentSwitches({ rows, ids, onToggle, note }: { rows: readonly AgentRow[]; ids: readonly string[]; onToggle: (id: string, on: boolean) => void; note?: (agent: Agent, on: boolean) => string | undefined }) {
  return rows.map(({ id, agent, position }) => {
    const on = ids.includes(id)
    const warning = agent && note?.(agent, on)
    const name = agent ? agent.name : t("usedBy.removedAgent")
    return (
      <SettingRow
        key={id}
        lead={agent ? <AgentFace name={agent.name} color={agent.color} position={position} size={24} /> : <span className="w-6" />}
        title={name}
        hint={warning ?? (agent ? (agent.archivedAt ? t("usedBy.archived") : agent.title) : t("usedBy.removed"))}
        {...(warning && { tone: "warning" as const })}
        control={<Switch isSelected={on} onChange={(next) => onToggle(id, next)} aria-label={name}>{""}</Switch>}
      />
    )
  })
}

export function UsedByField({ state, team }: { state: UsedByState; team: readonly Agent[] }) {
  const [query, setQuery] = useState("")
  const mates = team.filter(isTeammate)
  const removed = gone(state.ids, team)
  // Teammates, then the picked ones that are no longer (their name is still known when the list has it).
  const rows = [...mates.map((a) => ({ id: a.id, agent: a as Agent | undefined, position: team.indexOf(a) })), ...removed.map((id) => ({ id, agent: team.find((a) => a.id === id), position: 0 }))].sort(
    (a, b) => Number(!state.first.includes(a.id)) - Number(!state.first.includes(b.id))
  )
  const q = query.trim().toLowerCase()
  const shown = rows.filter((r) => state.ids.includes(r.id) || q === "" || (r.agent?.name.toLowerCase().includes(q) ?? false))
  const problem = removed.length > 0 ? t("usedBy.goneHint") : !state.all && state.ids.length === 0 ? t("usedBy.pickOne") : undefined
  return (
    <FieldBlock className="gap-2.5">
      <div>
        <RowTitle className="block">{t("usedBy.title")}</RowTitle>
        <Muted className="block">{t("usedBy.hint")}</Muted>
      </div>
      <Segmented
        label={t("usedBy.title")}
        options={[{ id: "all", label: t("usedBy.allAgents") }, { id: "pick", label: t("usedBy.choose") }]}
        value={state.all ? "all" : "pick"}
        onChange={(id) => state.setAll(id === "all")}
      />
      {!state.all && (
        <>
          {rows.length > SEARCH_FROM && (
            <SearchField fill label={t("usedBy.search")} value={query} onChange={setQuery} />
          )}
          <RowCard>
            <AgentSwitches rows={shown} ids={state.ids} onToggle={state.toggle} />
          </RowCard>
          {q !== "" && rows.every((r) => !(r.agent?.name.toLowerCase().includes(q) ?? false)) && <Muted>{t("usedBy.noMatch")}</Muted>}
        </>
      )}
      {problem && (state.ids.length === 0 ? <Muted>{problem}</Muted> : <ErrorLine>{problem}</ErrorLine>)}
    </FieldBlock>
  )
}
