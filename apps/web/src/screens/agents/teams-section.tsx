// The Teams tab of the agents list: its hint and "New team", then a table with one row per team (a click edits it, ⋯ edits,
// adds an agent in the team or deletes it) and, with none, what a team is for.
import { t } from "@zorel/i18n"
import { AgentFace, Button, EmptyState, IconButton, Menu } from "@zorel/ui"
import { MoreHorizontal, Plus, Users } from "lucide-react"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { newAgentPath } from "./new-agent-menu.tsx"
import { TeamEditor } from "./team-editor.tsx"
import type { Agent, AgentTeam, Project } from "./types.ts"
import { Confirm } from "./ui.tsx"

/** The members a team's row shows as faces. */
const FACES = 6

export function TeamsSection({ teams, agents, projects, onChanged }: { teams: readonly AgentTeam[]; agents: readonly Agent[]; projects: readonly Project[]; onChanged: () => void }) {
  const navigate = useNavigate()
  const [editing, setEditing] = useState<AgentTeam | "new" | null>(null)
  const [deleting, setDeleting] = useState<AgentTeam | null>(null)
  const [error, setError] = useState<string | null>(null)
  const where = (team: AgentTeam) => (team.projectId === null ? t("teams.global") : (projects.find((p) => p.id === team.projectId)?.name ?? ""))
  const onAction = (team: AgentTeam) => (id: string) => (id === "edit" ? setEditing(team) : id === "agent" ? navigate(newAgentPath(team.projectId, team.id)) : setDeleting(team))
  return (
    <>
      <div className="ag-teams-head">
        <p className="ag-lead">{t("teams.hint")}</p>
        <Button size="sm" onPress={() => setEditing("new")}><Plus size={14} aria-hidden />{t("teams.new")}</Button>
      </div>
      {teams.length === 0 ? (
        <div id="teams-empty">
          <EmptyState scene="agents" title={t("teams.emptyTitle")} hint={t("teams.emptyHint")} />
        </div>
      ) : (
        <div className="ag-table ag-table-teams" role="table" aria-label={t("teams.title")}>
          <div className="ag-row ag-thead" role="row">
            <span role="columnheader">{t("teams.title")}</span>
            <span role="columnheader" className="ag-hide-s">{t("teams.colHandle")}</span>
            <span role="columnheader" className="ag-hide-s">{t("agents.colWhere")}</span>
            <span role="columnheader" className="ag-hide-m">{t("teams.members")}</span>
            <span role="columnheader" aria-hidden />
          </div>
          {teams.map((team) => {
            const members = team.agentIds.flatMap((id) => agents.filter((a) => a.id === id))
            return (
              <div key={team.id} className="ag-row" role="row">
                <div role="cell" className="ag-cell">
                  <button type="button" className="ag-row-main ag-row-button" onClick={() => setEditing(team)} aria-label={t("teams.edit", { name: team.name })}>
                    <Users size={16} aria-hidden />
                    <span className="ag-row-name">{team.name}</span>
                  </button>
                </div>
                <div role="cell" className="ag-cell ag-cell-muted ag-hide-s">@{team.handle}</div>
                <div role="cell" className="ag-cell ag-cell-muted ag-hide-s">{where(team)}</div>
                <div role="cell" className="ag-cell ag-hide-m ag-cell-faces">
                  <span className="ag-faces">{members.slice(0, FACES).map((a) => <AgentFace key={a.id} name={a.name} color={a.color} position={agents.indexOf(a)} size={24} />)}</span>
                  <span className="ag-cell-muted">{t("teams.count", { count: members.length })}</span>
                </div>
                <div role="cell" className="ag-cell ag-cell-end">
                  <Menu
                    trigger={<IconButton icon={MoreHorizontal} label={t("teams.actions", { name: team.name })} />}
                    items={[{ id: "edit", label: t("teams.edit", { name: team.name }) }, { id: "agent", label: t("teams.newAgent") }, { id: "delete", label: t("common.delete"), danger: true }]}
                    onAction={onAction(team)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
      {error && <p className="ag-error" role="alert">{error}</p>}
      {editing && <TeamEditor team={editing === "new" ? undefined : editing} agents={agents} projects={projects} onClose={() => setEditing(null)} onSaved={onChanged} />}
      {deleting && (
        <Confirm
          isOpen
          title={t("teams.deleteTitle", { name: deleting.name })}
          body={t("teams.deleteBody")}
          action={t("common.delete")}
          onClose={() => setDeleting(null)}
          onConfirm={() => void engine.agents.removeTeam(deleting.id).then(onChanged, (e: Error) => setError(e.message))}
        />
      )}
    </>
  )
}
