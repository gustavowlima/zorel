// The Teams tab lists existing teams and opens the editor from the top bar or a row.
import { t } from "@zorel/i18n"
import { AgentFace, EmptyState, IconButton, Menu } from "@zorel/ui"
import { More, People } from "@zorel/icons"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { newAgentPath } from "./new-agent-menu"
import { TeamEditor } from "./team-editor"
import type { Agent, AgentTeam, Project } from "./types"
import { CARD, Row } from "./rows"
import { Confirm, ErrorText, Lead } from "./ui"

/** The members a team's row shows as faces. */
const FACES = 6

export function TeamsSection({ teams, agents, projects, onChanged, newTeam, onNewTeamClose }: { teams: readonly AgentTeam[]; agents: readonly Agent[]; projects: readonly Project[]; onChanged: () => void; newTeam: boolean; onNewTeamClose: () => void }) {
  const navigate = useNavigate()
  const [editing, setEditing] = useState<AgentTeam | null>(null)
  const [deleting, setDeleting] = useState<AgentTeam | null>(null)
  const [error, setError] = useState<string | null>(null)
  const where = (team: AgentTeam) => (team.projectId === null ? t("teams.global") : (projects.find((p) => p.id === team.projectId)?.name ?? ""))
  const onAction = (team: AgentTeam) => (id: string) => (id === "edit" ? setEditing(team) : id === "agent" ? navigate(newAgentPath(team.projectId, team.id)) : setDeleting(team))
  return (
    <>
      {teams.length === 0 ? (
        <div id="teams-empty">
          <EmptyState scene="agents" title={t("teams.emptyTitle")} hint={t("teams.emptyHint")} />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Lead>{t("teams.hint")}</Lead>
          <ul className={CARD} aria-label={t("teams.title")}>
            {teams.map((team) => {
              const members = team.agentIds.flatMap((id) => agents.filter((a) => a.id === id))
              return (
                <li key={team.id} className="relative flex min-h-18 items-center gap-4 px-5 py-2 transition-colors duration-(--dur-fast) hover:bg-hover phone:px-4">
                  <div className="flex min-w-0 flex-1">
                    <Row.Main cover onClick={() => setEditing(team)} aria-label={t("teams.edit", { name: team.name })}>
                      <People size={16} aria-hidden />
                      <Row.Text className="gap-0">
                        <Row.Name>{team.name}</Row.Name>
                        <Row.Line>@{team.handle} · {where(team)}</Row.Line>
                      </Row.Text>
                    </Row.Main>
                  </div>
                  <span className="inline-flex gap-1 phone:hidden" aria-hidden>{members.slice(0, FACES).map((a) => <AgentFace key={a.id} name={a.name} color={a.color} position={agents.indexOf(a)} size={24} />)}</span>
                  <span className="w-24 flex-none text-right text-small text-fg-muted">{t("teams.count", { count: members.length })}</span>
                  <span className="relative z-1 flex-none">
                    <Menu
                      trigger={<IconButton icon={More} label={t("teams.actions", { name: team.name })} />}
                      items={[{ id: "edit", label: t("teams.edit", { name: team.name }) }, { id: "agent", label: t("teams.newAgent") }, { id: "delete", label: t("common.delete"), danger: true }]}
                      onAction={onAction(team)}
                    />
                  </span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
      {error && <ErrorText role="alert">{error}</ErrorText>}
      {editing && <TeamEditor team={editing} agents={agents} projects={projects} onClose={() => setEditing(null)} onSaved={onChanged} />}
      {newTeam && <TeamEditor agents={agents} projects={projects} onClose={onNewTeamClose} onSaved={onChanged} />}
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
