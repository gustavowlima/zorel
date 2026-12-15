// The Teams tab of the agents list: its hint and "New team", then a table with one row per team (a click edits it, ⋯ edits,
// adds an agent in the team or deletes it) and, with none, what a team is for.
import { t } from "@zorel/i18n"
import { AgentFace, Button, EmptyState, IconButton, Menu } from "@zorel/ui"
import { More, Plus, People } from "@zorel/icons"
import { useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { newAgentPath } from "./new-agent-menu.tsx"
import { TeamEditor } from "./team-editor.tsx"
import type { Agent, AgentTeam, Project } from "./types.ts"
import { Row } from "./rows.tsx"
import { CELL_MUTED, Table } from "./table.tsx"
import { Confirm, ErrorText, Lead } from "./ui.tsx"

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
      <div className="flex items-center justify-between gap-3">
        <Lead>{t("teams.hint")}</Lead>
        <Button size="sm" onPress={() => setEditing("new")}><Plus size={16} aria-hidden />{t("teams.new")}</Button>
      </div>
      {teams.length === 0 ? (
        <div id="teams-empty">
          <EmptyState scene="agents" title={t("teams.emptyTitle")} hint={t("teams.emptyHint")} />
        </div>
      ) : (
        <Table columns="teams" label={t("teams.title")}>
          <Table.Head>
            <Table.Col>{t("teams.title")}</Table.Col>
            <Table.Col hide="s">{t("teams.colHandle")}</Table.Col>
            <Table.Col hide="s">{t("agents.colWhere")}</Table.Col>
            <Table.Col hide="m">{t("teams.members")}</Table.Col>
            <Table.Col aria-hidden />
          </Table.Head>
          {teams.map((team) => {
            const members = team.agentIds.flatMap((id) => agents.filter((a) => a.id === id))
            return (
              <Table.Row key={team.id}>
                <Table.Cell>
                  <Row.Main onClick={() => setEditing(team)} aria-label={t("teams.edit", { name: team.name })}>
                    <People size={16} aria-hidden />
                    <Row.Name>{team.name}</Row.Name>
                  </Row.Main>
                </Table.Cell>
                <Table.Cell hide="s" className={CELL_MUTED}>@{team.handle}</Table.Cell>
                <Table.Cell hide="s" className={CELL_MUTED}>{where(team)}</Table.Cell>
                <Table.Cell hide="m" className="flex items-center gap-2.5">
                  <span className="inline-flex [&>*:not(:first-child)]:-ml-1.5">{members.slice(0, FACES).map((a) => <AgentFace key={a.id} name={a.name} color={a.color} position={agents.indexOf(a)} size={24} />)}</span>
                  <span className={CELL_MUTED}>{t("teams.count", { count: members.length })}</span>
                </Table.Cell>
                <Table.Cell end className="flex justify-end">
                  <Menu
                    trigger={<IconButton icon={More} label={t("teams.actions", { name: team.name })} />}
                    items={[{ id: "edit", label: t("teams.edit", { name: team.name }) }, { id: "agent", label: t("teams.newAgent") }, { id: "delete", label: t("common.delete"), danger: true }]}
                    onAction={onAction(team)}
                  />
                </Table.Cell>
              </Table.Row>
            )
          })}
        </Table>
      )}
      {error && <ErrorText role="alert">{error}</ErrorText>}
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
