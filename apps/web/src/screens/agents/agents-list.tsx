// The agents (the web app's agents.tsx), in three tabs: Agents (a table: face and name, role, where it works (spec 041: the
// channels and projects it was added to, changed from the cell), model, what it does now, ⋯), Teams, and Archived (when there are any). The search sits in
// the top bar; the toolbar has two filters (working now, waiting on you). A row opens the agent's page; on hover Watch takes you to the chat
// it works in, and ⋯ archives, restores, exports or deletes it (never the last one: every chat needs an agent).
import { t } from "@zorel/i18n"
import { EmptyState, Page, SearchField, Segmented } from "@zorel/ui"
import { useState } from "react"
import { useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AgentRow, statusOf } from "./agent-row.tsx"
import { useModelCatalog, useStatuses } from "./data.ts"
import { NewAgentMenu } from "./new-agent-menu.tsx"
import { isTeammate, matchesQuery, placesOf } from "./rules.ts"
import { TeamsSection } from "./teams-section.tsx"
import { WhereMenu } from "./where-menu.tsx"
import type { Agent } from "./types.ts"
import { Confirm, refusal } from "./ui.tsx"
import { Loaded } from "../../components/loaded"
import { TopBar } from "../../shell/top-bar"

type Tab = "agents" | "teams" | "archived"
type Filter = "working" | "waiting"

export function AgentsList() {
  const agents = useResource(() => engine.agents.list(), ["agents"])
  const teams = useResource(() => engine.agents.teams(), ["teams"])
  const projects = useResource(() => engine.agents.projects(), ["projects"])
  const chats = useResource(() => engine.agents.chats(), ["chats"])
  const catalog = useModelCatalog()
  const statuses = useStatuses()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter | null>(null)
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
    <Page className="ag-page">
      <TopBar title={t("agents.title")}>
        {params.get("tab") !== "teams" && <SearchField size="sm" label={t("agents.search")} value={query} onChange={setQuery} />}
        <NewAgentMenu project={null} style="primary" />
      </TopBar>
      {error && <p className="ag-error" role="alert">{error}</p>}
      <Loaded resource={agents.state} reload={agents.reload}>
        {(all) => {
          const team = all.filter(isTeammate)
          const archived = all.filter((a) => !a.builtin && a.archivedAt !== null)
          const teamList = teams.state.kind === "ready" ? teams.state.data : []
          const projectList = projects.state.kind === "ready" ? projects.state.data : []
          const asked = params.get("tab")
          const tab: Tab = asked === "teams" || (asked === "archived" && archived.length > 0) ? asked : "agents"
          const pick = (next: string) => {
            const p = new URLSearchParams(params)
            p.set("tab", next)
            setParams(p, { replace: true })
          }
          const q = query.trim().toLowerCase()
          const state = (a: Agent) => statusOf(a, statuses)?.state
          const passes = (a: Agent) => matchesQuery(a, q) && (filter === null || state(a) === (filter === "working" ? "running" : "waiting"))
          const count = (f: Filter) => team.filter((a) => state(a) === (f === "working" ? "running" : "waiting")).length
          const only = team.length === 1
          const chatList = chats.state.kind === "ready" ? chats.state.data : []
          const channels = chatList.filter((c) => c.parentId === null && c.projectId === null)
          const whereOf = (a: Agent) => (<WhereMenu agent={a} places={placesOf(a.id, chatList, projectList, all, teamList)} channels={channels} projects={projectList} onFailed={setError} />)
          const row = (a: Agent) => (
            <AgentRow key={a.id} agent={a} position={all.indexOf(a)} status={statusOf(a, statuses)} models={models} where={whereOf(a)} only={only} onArchive={archive} onDelete={setDeleting} />
          )
          const listed = team.filter(passes)
          const table = (rows: React.ReactNode) => (
            <div className="ag-table" role="table" aria-label={t("agents.title")}>
              <div className="ag-row ag-thead" role="row">
                <span role="columnheader">{t("agents.colAgent")}</span>
                <span role="columnheader" className="ag-hide-s">{t("agents.colRole")}</span>
                <span role="columnheader" className="ag-hide-s">{t("agents.colWhere")}</span>
                <span role="columnheader" className="ag-hide-m">{t("agents.colModel")}</span>
                <span role="columnheader">{t("agents.colNow")}</span>
                <span role="columnheader" aria-hidden />
              </div>
              {rows}
            </div>
          )
          return (
            <>
              <div className="ag-tabs-row">
                <Segmented role="tabs" label={t("agents.tabsLabel")} value={tab} onChange={pick}
                  options={[
                    { id: "agents", label: t("agents.title"), count: team.length },
                    { id: "teams", label: t("teams.title"), count: teamList.length },
                    ...(archived.length > 0 ? [{ id: "archived", label: t("agents.archived"), count: archived.length }] : [])
                  ]}
                />
                {tab === "agents" && (
                  <div className="ag-toolbar">
                    {(["working", "waiting"] as const).map((f) => (
                      <button key={f} type="button" className="ag-filter" aria-pressed={filter === f} onClick={() => setFilter(filter === f ? null : f)}>
                        {f === "working" ? t("agents.workingNow") : t("agents.waitingYou")}
                        <span className="mem-count">{count(f)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {tab === "agents" && (
                team.length === 0 ? (
                  <div id="agents-empty"><EmptyState scene="agents" title={t("agents.empty")} hint={t("agents.emptyHint")} action={<NewAgentMenu project={null} style="primary" />} /></div>
                ) : listed.length === 0 ? (
                  <p className="ag-lead">{filter ? t(filter === "working" ? "agents.noWork" : "agents.noWaiting") : t("agents.noMatch")}</p>
                ) : table(listed.map(row))
              )}
              {tab === "teams" && <TeamsSection teams={teamList} agents={all} projects={projectList} onChanged={teams.reload} />}
              {tab === "archived" && (
                <>
                  <p className="ag-lead">{t("agents.archivedHint")}</p>
                  {table(archived.filter((a) => matchesQuery(a, q)).map(row))}
                </>
              )}
            </>
          )
        }}
      </Loaded>
      {deleting && (
        <Confirm isOpen title={t("agent.deleteTitle", { name: deleting.name })} body={t("agent.deleteBody")} action={t("agent.deleteAction")} onClose={() => setDeleting(null)} onConfirm={() => remove(deleting)} />
      )}
    </Page>
  )
}
