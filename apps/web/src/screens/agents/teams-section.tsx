// The Teams section of the agents list: the title with a count, its hint, "New team"; one row per team (a click edits it,
// ⋯ edits, adds an agent in the team or deletes it) and, with none, what a team is for.
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, Menu, Section } from "@zorel/ui"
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
  const title = teams.length > 0 ? `${t("teams.title")} · ${teams.length}` : t("teams.title")
  const where = (team: AgentTeam) => (team.projectId === null ? t("teams.global") : (projects.find((p) => p.id === team.projectId)?.name ?? ""))
  const onAction = (team: AgentTeam) => (id: string) => (id === "edit" ? setEditing(team) : id === "agent" ? navigate(newAgentPath(team.projectId, team.id)) : setDeleting(team))
  return (
    <Section title={title} note={t("teams.hint")} action={<Button size="sm" onPress={() => setEditing("new")}><Plus size={14} aria-hidden />{t("teams.new")}</Button>}>
      {teams.length === 0 ? (
        <div className="ag-list ag-empty" id="teams-empty">
          <Users size={20} aria-hidden />
          <strong>{t("teams.emptyTitle")}</strong>
          <span>{t("teams.emptyHint")}</span>
        </div>
      ) : (
        <ul className="ag-list">
          {teams.map((team) => {
            const members = team.agentIds.flatMap((id) => agents.filter((a) => a.id === id))
            return (
              <li key={team.id} className="ag-row">
                <button type="button" className="ag-row-main" style={{ background: "none", border: 0, font: "inherit", color: "inherit", textAlign: "left" }} onClick={() => setEditing(team)} aria-label={t("teams.edit", { name: team.name })}>
                  <Users size={16} aria-hidden />
                  <span className="ag-row-text">
                    <span className="ag-row-name">{team.name}</span>
                    <span className="ag-row-line">{`@${team.handle} · ${where(team)} · ${t("teams.count", { count: members.length })}`}</span>
                  </span>
                </button>
                <div className="ag-row-tail">
                  <span className="ag-faces">{members.slice(0, FACES).map((a) => <AgentFace key={a.id} color={a.color} position={agents.indexOf(a)} size={24} />)}</span>
                  <Menu
                    trigger={<IconButton icon={MoreHorizontal} label={t("teams.actions", { name: team.name })} />}
                    items={[{ id: "edit", label: t("teams.edit", { name: team.name }) }, { id: "agent", label: t("teams.newAgent") }, { id: "delete", label: t("common.delete"), danger: true }]}
                    onAction={onAction(team)}
                  />
                </div>
              </li>
            )
          })}
        </ul>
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
    </Section>
  )
}
