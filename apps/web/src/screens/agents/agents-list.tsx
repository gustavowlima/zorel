// The agents, in three tabs: Agents (cards by what they need: waiting for you, working now, available), Teams, and Archived
// (when there are any). Pressing an agent opens the inspector beside the list (inspector.tsx); on a phone it opens the
// agent's page. The search sits in the top bar; ⋯ exports, archives, restores or deletes (never the last one: every chat
// needs an agent).
import { t } from "@zorel/i18n"
import { Button, EmptyState, ListGroup, Page, Segmented, cx, usePhone, ConfirmDialog } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useState } from "react"
import { useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AgentRow, statusOf } from "./agent-row"
import { ROWS } from "./rows"
import { type ChatStatus, useModelCatalog, useStatuses } from "./data"
import { Inspector } from "./inspector"
import { m } from "./messages"
import { NewAgentMenu } from "./new-agent-menu"
import { isTeammate, matchesQuery, placesOf } from "./rules"
import { Starters } from "./starters"
import { TeamsSection } from "./teams-section"
import { WhereMenu } from "./where-menu"
import type { Agent } from "./types"
import { ErrorText, Lead, refusal } from "./ui"
import { Loaded } from "../../components/loaded"
import { chatTitle } from "../../shell/labels"
import { useMedia } from "../../shell/phone-nav"
import { actionOf } from "../../shell/rules"
import { useScreenSearch } from "../../shell/screen-search"
import { useShell } from "../../shell/store"
import { TopBar } from "../../shell/top-bar"

type Tab = "agents" | "teams" | "archived"
const GROUPS = [["waiting", "waitingGroup"], ["running", "workingGroup"], ["free", "availableGroup"]] as const
const groupOf = (status: ChatStatus | undefined) => (status?.state === "waiting" || status?.state === "running" ? status.state : "free")

export function AgentsList() {
  const agents = useResource(() => engine.agents.list(), ["agents"], "agents.list")
  const teams = useResource(() => engine.agents.teams(), ["teams"], "agents.teams")
  const projects = useResource(() => engine.agents.projects(), ["projects"], "agents.projects")
  const chats = useResource(() => engine.agents.chats(), ["chats"], "agents.chats")
  const catalog = useModelCatalog()
  const statuses = useStatuses()
  const { approvals } = useShell()
  const phone = usePhone()
  // Under this width the inspector has no room beside the list: it floats over it and opens only when asked.
  const tight = useMedia("(max-width: 1279px)")
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState("")
  // undefined: nobody chose yet, so the one waiting for you is shown; null: closed.
  const [picked, setPicked] = useState<string | null | undefined>(undefined)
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

  const all = agents.state.kind === "ready" ? agents.state.data : []
  const team = all.filter(isTeammate)
  const archived = all.filter((a) => !a.builtin && a.archivedAt !== null)
  const teamList = teams.state.kind === "ready" ? teams.state.data : []
  const projectList = projects.state.kind === "ready" ? projects.state.data : []
  const chatList = chats.state.kind === "ready" ? chats.state.data : []
  const asked = params.get("tab")
  const tab: Tab = asked === "teams" || (asked === "archived" && archived.length > 0) ? asked : "agents"
  const pick = (next: string) => {
    const p = new URLSearchParams(params)
    p.set("tab", next)
    setParams(p, { replace: true })
  }
  const waitingAgent = team.find((a) => statusOf(a, statuses)?.state === "waiting")
  const openId = phone || tab !== "agents" ? null : picked === undefined ? (tight ? null : waitingAgent?.id) : picked
  const open = team.find((a) => a.id === openId)

  const only = team.length === 1
  const channels = chatList.filter((c) => c.parentId === null && c.projectId === null)
  const placesFor = (a: Agent) => placesOf(a.id, chatList, projectList, all, teamList)
  const whereOf = (a: Agent, label?: string) => <WhereMenu {...(label && { label })} agent={a} places={placesFor(a)} channels={channels} projects={projectList} onFailed={setError} />
  const title = (id: string | undefined) => {
    const chat = chatList.find((c) => c.id === id)
    return chat ? chatTitle(chat) : ""
  }
  /** What an agent's row says it is doing, or (quiet) what it did last. */
  const doing = (a: Agent, status: ChatStatus | undefined): { text: string; quiet: boolean } => {
    if (status?.state === "waiting") {
      const approval = approvals.find((x) => x.agentId === a.id)
      return { text: (approval?.title ? actionOf(approval.title) : approval?.summary) || title(status.chatId) || t("agents.waitingYou"), quiet: false }
    }
    if (status?.state === "running") return { text: status.label || title(status.chatId) || t("agents.workingNow"), quiet: false }
    const last = chatList.filter((c) => c.agentIds.includes(a.id) && c.lastAt).sort((x, y) => (y.lastAt ?? 0) - (x.lastAt ?? 0))[0]
    return { text: last ? m("last", { title: chatTitle(last) }) : "", quiet: true }
  }
  const actions = { only, onArchive: archive, onDelete: setDeleting }
  const row = (a: Agent) => {
    const status = statusOf(a, statuses)
    const now = doing(a, status)
    return <AgentRow key={a.id} agent={a} position={all.indexOf(a)} status={status} doing={now.text} quiet={now.quiet} models={models} where={whereOf(a)} selected={a.id === open?.id} onSelect={phone || a.archivedAt !== null ? undefined : setPicked} {...actions} />
  }
  const q = query.trim().toLowerCase()
  const listed = team.filter((a) => matchesQuery(a, q))

  const bar = (
    <TopBar title={t("agents.title")}>
      {search.button}
      {agents.state.kind === "ready" && (
        // biome-ignore lint/a11y/useValidAriaRole: `role` is Segmented's own variant prop ("tabs" picks the tab-strip rendering), not an ARIA role attribute.
        <Segmented role="tabs" label={t("agents.tabsLabel")} value={tab} onChange={pick}
          options={[
            { id: "agents", label: t("agents.title"), count: team.length },
            { id: "teams", label: t("teams.title"), count: teamList.length },
            ...(archived.length > 0 ? [{ id: "archived", label: t("agents.archived"), count: archived.length }] : [])
          ]}
        />
      )}
      {isTeams ? (
        <Button variant="primary" onPress={() => setNewTeam(true)}><Plus size={16} aria-hidden />{t("teams.new")}</Button>
      ) : <NewAgentMenu project={null} style={waitingAgent ? "secondary" : "primary"} />}
    </TopBar>
  )
  const content = (
    <>
      {search.bar}
      {error && <ErrorText role="alert">{error}</ErrorText>}
      <Loaded resource={agents.state} reload={agents.reload}>
        {() => (
          <>
            {tab === "agents" && (
              team.length === 0 ? (
                <>
                  <div id="agents-empty"><EmptyState compact scene="agents" title={t("agents.empty")} hint={t("agents.emptyHint")} /></div>
                  {/* First use only: someone who archived their agents already knows the way in. */}
                  {archived.length === 0 && <Starters />}
                </>
              ) : listed.length === 0 ? (
                <Lead>{t("agents.noMatch")}</Lead>
              ) : GROUPS.map(([group, label]) => {
                const rows = listed.filter((a) => groupOf(statusOf(a, statuses)) === group)
                return rows.length === 0 ? null : (
                  <ListGroup key={group} title={m(label)} count={rows.length}>
                    <ul className={ROWS}>{rows.map(row)}</ul>
                  </ListGroup>
                )
              })
            )}
            {tab === "teams" && <TeamsSection teams={teamList} agents={all} projects={projectList} onChanged={teams.reload} newTeam={newTeam} onNewTeamClose={() => setNewTeam(false)} />}
            {tab === "archived" && (
              <ListGroup title={t("agents.archived")} count={archived.length} note={t("agents.archivedHint")}>
                <ul className={ROWS}>{archived.filter((a) => matchesQuery(a, q)).map(row)}</ul>
              </ListGroup>
            )}
          </>
        )}
      </Loaded>
      {deleting && (
        <ConfirmDialog isOpen title={t("agent.deleteTitle", { name: deleting.name })} body={t("agent.deleteBody")} action={t("agent.deleteAction")} cancel={t("common.cancel")} onCancel={() => setDeleting(null)} onConfirm={() => { setDeleting(null); remove(deleting) }} />
      )}
    </>
  )

  return (
    <div className="relative flex h-full min-h-0">
      {bar}
      <div className="zr-fade-end min-w-0 flex-1 overflow-y-auto">
        <Page list className="@container min-h-full">{content}</Page>
      </div>
      {open && <Inspector agent={open} position={all.indexOf(open)} status={statusOf(open, statuses)} chats={chatList} places={placesFor(open)} where={whereOf(open, m("change"))} floating={tight} onClose={() => setPicked(null)} {...actions} />}
    </div>
  )
}
