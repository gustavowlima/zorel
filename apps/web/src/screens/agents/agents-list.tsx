// The agents (the web app's agents.tsx), in three tabs: Agents (a table: face and name, role, where it works (spec 041: the
// channels and projects it was added to, changed from the cell), model, what it does now, ⋯), Teams, and Archived (when there are any). The search sits in
// the top bar; the toolbar has two filters (working now, waiting on you). A row opens the agent's page; on hover Watch takes you to the chat
// it works in, and ⋯ archives, restores, exports or deletes it (never the last one: every chat needs an agent).
import { t } from "@zorel/i18n"
import { Button, EmptyState, FilterChip, Page, Segmented } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useState } from "react"
import { useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AgentRow, statusOf } from "./agent-row"
import { Table } from "./table"
import { useModelCatalog, useStatuses } from "./data"
import { NewAgentMenu } from "./new-agent-menu"
import { isTeammate, matchesQuery, placesOf } from "./rules"
import { Starters } from "./starters"
import { TeamsSection } from "./teams-section"
import { WhereMenu } from "./where-menu"
import type { Agent } from "./types"
import { Confirm, ErrorText, Lead, refusal } from "./ui"
import { Loaded } from "../../components/loaded"
import { useScreenSearch } from "../../shell/screen-search"
import { PageControls, TopBar } from "../../shell/top-bar"

type Tab = "agents" | "teams" | "archived"
type Filter = "working" | "waiting"

export function AgentsList() {
  const agents = useResource(() => engine.agents.list(), ["agents"], "agents.list")
  const teams = useResource(() => engine.agents.teams(), ["teams"], "agents.teams")
  const projects = useResource(() => engine.agents.projects(), ["projects"], "agents.projects")
  const chats = useResource(() => engine.agents.chats(), ["chats"], "agents.chats")
  const catalog = useModelCatalog()
  const statuses = useStatuses()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter | null>(null)
  const [deleting, setDeleting] = useState<Agent | null>(null)
  const isTeams = params.get("tab") === "teams"
  const [newTeam, setNewTeam] = useState(false)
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

  const search = useScreenSearch({ label: t("agents.search"), value: query, onChange: setQuery, enabled: !isTeams })

  return (
    <Page className="@container gap-2.5!">
      <TopBar title={t("agents.title")}>
        {search.button}
        {isTeams ? (
          <Button variant="primary" onPress={() => setNewTeam(true)}><Plus size={16} aria-hidden />{t("teams.new")}</Button>
        ) : <NewAgentMenu project={null} style="primary" />}
      </TopBar>
      {search.bar}
      {error && <ErrorText role="alert">{error}</ErrorText>}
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
          const filters = (["working", "waiting"] as const).map((id) => ({ id, total: count(id) })).filter(({ id, total }) => total > 0 || filter === id)
          const only = team.length === 1
          const chatList = chats.state.kind === "ready" ? chats.state.data : []
          const channels = chatList.filter((c) => c.parentId === null && c.projectId === null)
          const whereOf = (a: Agent) => (<WhereMenu agent={a} places={placesOf(a.id, chatList, projectList, all, teamList)} channels={channels} projects={projectList} onFailed={setError} />)
          const row = (a: Agent) => (
            <AgentRow key={a.id} agent={a} position={all.indexOf(a)} status={statusOf(a, statuses)} models={models} where={whereOf(a)} only={only} onArchive={archive} onDelete={setDeleting} />
          )
          const listed = team.filter(passes)
          const table = (rows: React.ReactNode) => (
            <Table columns="agents" label={t("agents.title")}>
              <Table.Head>
                <Table.Col>{t("agents.colAgent")}</Table.Col>
                <Table.Col hide="s">{t("agents.colRole")}</Table.Col>
                <Table.Col hide="s">{t("agents.colWhere")}</Table.Col>
                <Table.Col hide="m">{t("agents.colModel")}</Table.Col>
                <Table.Col hide="phone">{t("agents.colNow")}</Table.Col>
                <Table.Col aria-hidden />
              </Table.Head>
              {rows}
            </Table>
          )
          return (
            <>
              <PageControls>
                {tab === "agents" && filters.length > 0 && (
                  <div className="flex items-center gap-2">
                    {filters.map(({ id, total }) => (
                      <FilterChip key={id} label={id === "working" ? t("agents.workingNow") : t("agents.waitingYou")}
                        count={total} selected={filter === id} onPress={() => setFilter(filter === id ? null : id)} />
                    ))}
                  </div>
                )}
                {/* biome-ignore lint/a11y/useValidAriaRole: `role` is Segmented's own variant prop ("tabs" picks the tab-strip rendering), not an ARIA role attribute. */}
                <Segmented role="tabs" label={t("agents.tabsLabel")} value={tab} onChange={pick}
                  options={[
                    { id: "agents", label: t("agents.title"), count: team.length },
                    { id: "teams", label: t("teams.title"), count: teamList.length },
                    ...(archived.length > 0 ? [{ id: "archived", label: t("agents.archived"), count: archived.length }] : [])
                  ]}
                />
              </PageControls>
              {tab === "agents" && (
                team.length === 0 ? (
                  <>
                    <div id="agents-empty"><EmptyState compact scene="agents" title={t("agents.empty")} hint={t("agents.emptyHint")} /></div>
                    {/* First use only: someone who archived their agents already knows the way in. */}
                    {archived.length === 0 && <Starters />}
                  </>
                ) : listed.length === 0 ? (
                  <Lead>{filter ? t(filter === "working" ? "agents.noWork" : "agents.noWaiting") : t("agents.noMatch")}</Lead>
                ) : table(listed.map(row))
              )}
              {tab === "teams" && <TeamsSection teams={teamList} agents={all} projects={projectList} onChanged={teams.reload} newTeam={newTeam} onNewTeamClose={() => setNewTeam(false)} />}
              {tab === "archived" && (
                <>
                  <Lead>{t("agents.archivedHint")}</Lead>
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
