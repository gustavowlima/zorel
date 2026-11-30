// The agents (the web app's agents.tsx): Zorel pinned on top, the teams, then every teammate, global ones first and then
// each project's, each with its face (working, waiting), what it does and its model. A row opens the agent's page; its tags
// say what differs from the default; on hover Watch takes you to the chat it works in, and ⋯ archives, restores, exports or
// deletes it (never the last one: every chat needs an agent, so that row has no menu). "New agent" is one menu; archived
// agents fold away at the end. A team past 8 agents gets a search field.
import { t } from "@zorel/i18n"
import { Button, Field, Section } from "@zorel/ui"
import { Users } from "lucide-react"
import { useState } from "react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AgentRow, statusOf } from "./agent-row.tsx"
import { useModelCatalog, useStatuses } from "./data.ts"
import { NewAgentMenu } from "./new-agent-menu.tsx"
import { groupAgents, isTeammate, isZorel, lowered, matchesQuery, SEARCH_AT } from "./rules.ts"
import { TeamsSection } from "./teams-section.tsx"
import type { Agent } from "./types.ts"
import { Confirm, refusal } from "./ui.tsx"
import { Loaded } from "../../components/loaded"
import { TopBar } from "../../shell/top-bar"

export function AgentsList() {
  const agents = useResource(() => engine.agents.list(), ["agents"])
  const teams = useResource(() => engine.agents.teams(), ["teams"])
  const projects = useResource(() => engine.agents.projects(), ["projects"])
  const catalog = useModelCatalog()
  const statuses = useStatuses()
  const [query, setQuery] = useState("")
  const [showArchived, setShowArchived] = useState(false)
  const [deleting, setDeleting] = useState<Agent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const models = catalog.state.kind === "ready" ? catalog.state.data.models : []

  const archive = (agent: Agent, archived: boolean) => {
    setError(null)
    // The list reloads when the engine says the agents changed.
    engine.agents.update(agent.id, { archived }).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))
  }
  const remove = (agent: Agent) => {
    setError(null)
    engine.agents.remove(agent.id).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))
  }

  return (
    <div className="ag-page">
      <TopBar title={t("agents.title")}><NewAgentMenu project={null} style="split" /></TopBar>
      <p className="ag-lead">{t("agents.subtitle")}</p>
      {error && <p className="ag-error" role="alert">{error}</p>}
      <Loaded resource={agents.state} reload={agents.reload}>
        {(all) => {
          const team = all.filter(isTeammate)
          const archived = all.filter((a) => !a.builtin && a.archivedAt !== null)
          const q = query.trim().toLowerCase()
          const zorel = all.find((a) => isZorel(a) && matchesQuery(a, q))
          const projectList = projects.state.kind === "ready" ? projects.state.data : []
          const groups = groupAgents(all, projectList, q)
          const only = team.length === 1
          const row = (a: Agent) => (
            <li key={a.id}>
              <AgentRow agent={a} position={all.indexOf(a)} status={statusOf(a, statuses)} models={models} only={only} onArchive={archive} onDelete={setDeleting} />
            </li>
          )
          const shown = groups.reduce((n, g) => n + g.agents.length, 0)
          return (
            <>
              {team.length > SEARCH_AT && (
                <div className="ag-search"><Field label={t("agents.search")} placeholder={t("agents.search")} value={query} onChange={setQuery} /></div>
              )}
              {team.length === 0 && (
                <div className="ag-list ag-empty" id="agents-empty">
                  <Users size={20} aria-hidden />
                  <strong>{t("agents.empty")}</strong>
                  <span>{t("agents.emptyHint")}</span>
                </div>
              )}
              {team.length > 0 && shown === 0 && !zorel && <p className="ag-lead">{t("agents.noMatch")}</p>}
              {zorel && <ul className="ag-list">{row(zorel)}</ul>}
              {team.length > 0 && q === "" && (
                <TeamsSection teams={teams.state.kind === "ready" ? teams.state.data : []} agents={all} projects={projectList} onChanged={teams.reload} />
              )}
              {groups.map((g) => {
                const name = g.projectId === null ? t("agents.global") : (projectList.find((p) => p.id === g.projectId)?.name ?? "")
                const title = g.projectId === null ? `${name} · ${g.agents.length} · ${lowered(t("agents.globalHint"))}` : `${name} · ${g.agents.length}`
                return (
                  <Section key={g.projectId ?? "global"} title={title} action={g.projectId !== null ? <NewAgentMenu project={g.projectId} style="compact" label={t("nav.newAgentIn", { name })} /> : undefined}>
                    <ul className="ag-list">{g.agents.map(row)}</ul>
                  </Section>
                )
              })}
              {archived.length > 0 && (
                <Section
                  title={`${t("agents.archived")} · ${archived.length}`}
                  note={t("agents.archivedHint")}
                  action={<Button variant="ghost" size="sm" onPress={() => setShowArchived(!showArchived)}>{showArchived ? t("agents.hideArchived") : t("agents.showArchived")}</Button>}
                >
                  {showArchived && <ul className="ag-list">{archived.filter((a) => matchesQuery(a, q)).map(row)}</ul>}
                </Section>
              )}
            </>
          )
        }}
      </Loaded>
      {deleting && (
        <Confirm isOpen title={t("agent.deleteTitle", { name: deleting.name })} body={t("agent.deleteBody")} action={t("agent.deleteAction")} onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)} />
      )}
    </div>
  )
}
