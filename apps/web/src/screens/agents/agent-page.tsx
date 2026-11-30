// An agent's page (the web app's agent.tsx), in tabs: Work (what it does now, Chat with it, its sessions), Profile (who it
// is, its teams, its model and backup models, its token limits, its instructions), Tools and access, Memory and skills,
// Activity (every saved version, any older one restorable, and its routines). Profile and access edit a draft that one Save
// (in the head) saves, with Discard; the limits, the colour, learning and skills apply at once. A new agent (the blank form,
// route "new") has the profile and the tools only, and Create makes it. Unsaved edits are kept per agent (or per new agent
// in a place), so leaving the page and coming back shows them again. ⋯ exports, archives or deletes it (never the last).
import { t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, Menu, Segmented, type MenuEntry } from "@zorel/ui"
import { Check, MoreHorizontal } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AccessTab } from "./access-tab.tsx"
import { ActivityTab } from "./activity-tab.tsx"
import { useModelCatalog, useStatuses } from "./data.ts"
import { MemoryTab } from "./memory-tab.tsx"
import { ProfileTab } from "./profile-tab.tsx"
import { blankDraft, canSave, directChat, type Draft, draftChanged, draftKey, draftPayload, isTeammate, isZorel, savedDraft, termsPending } from "./rules.ts"
import { exportAgent } from "./transfer.tsx"
import { WorkTab } from "./work-tab.tsx"
import { Confirm, refusal } from "./ui.tsx"
import { Loaded } from "../../components/loaded"
import { TopBar } from "../../shell/top-bar"

export type Tab = "work" | "profile" | "tools" | "memory" | "activity"
const LABELS: Record<Tab, () => string> = { work: () => t("agent.tabs.work"), profile: () => t("agent.tabs.profile"), tools: () => t("agent.tabs.tools"), memory: () => t("agent.tabs.memory"), activity: () => t("agent.tabs.activity") }

/** The tabs a page shows: a new agent has its profile and its tools only; Zorel its work and profile. */
const tabsShown = (isNew: boolean, zorel: boolean): Tab[] => (isNew ? ["profile", "tools"] : zorel ? ["work", "profile"] : ["work", "profile", "tools", "memory", "activity"])

/** Unsaved profiles, kept for this run: leaving the page never loses them. */
const kept = new Map<string, Draft>()

export function AgentPage() {
  const { agentId } = useParams()
  const [params, setParams] = useSearchParams()
  const agents = useResource(() => engine.agents.list(), ["agents"])
  return (
    <Loaded resource={agents.state} reload={agents.reload}>
      {(all) => <Page key={agentId ?? `new:${params.get("project") ?? ""}`} all={all} id={agentId ?? null} params={params} setParams={setParams} />}
    </Loaded>
  )
}

function Page({ all, id, params, setParams }: { all: Awaited<ReturnType<typeof engine.agents.list>>; id: string | null; params: URLSearchParams; setParams: (p: URLSearchParams, o?: { replace: boolean }) => void }) {
  const navigate = useNavigate()
  const agent = id ? all.find((a) => a.id === id) : undefined
  const project = agent ? agent.projectId : (params.get("project") ?? null)
  const teams = useResource(() => engine.agents.teams(), ["teams"])
  const catalog = useModelCatalog()
  const prefs = useResource(() => engine.agents.preferences())
  const chats = useResource(() => engine.agents.chats(), ["chats"])
  const projects = useResource(() => engine.agents.projects(), ["projects"])
  const statuses = useStatuses()
  const [accepted, setAccepted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const teamList = teams.state.kind === "ready" ? teams.state.data : []
  const key = draftKey(id, project)

  const saved: Draft | undefined = id
    ? agent && (teams.state.kind === "ready" ? savedDraft(agent, teamList.filter((tm) => tm.agentIds.includes(agent.id)).map((tm) => tm.id)) : undefined)
    : blankDraft(params.get("team"))
  const [draft, setDraft] = useState<Draft | undefined>(() => kept.get(key))
  // The draft starts from what is kept, else from what is saved, once it is known.
  useEffect(() => { if (!draft && saved) setDraft(saved) }, [draft, saved])
  // A save, a restore or another device changed what is saved: a draft that had no edits follows it.
  const lastSaved = useRef(saved)
  useEffect(() => {
    const before = lastSaved.current
    lastSaved.current = saved
    if (before && saved && draft && !draftChanged(draft, before) && draftChanged(saved, before)) setDraft(saved)
  }, [saved]) // eslint-disable-line react-hooks/exhaustive-deps
  const changed = draft && saved ? draftChanged(draft, saved) : false
  useEffect(() => {
    if (!draft) return
    if (changed && (id !== null || draft.name.trim() !== "")) kept.set(key, draft)
    else kept.delete(key)
  }, [draft, changed, id, key])

  if (id && !agent) return <div className="ag-page"><p className="ag-lead">{t("agents.empty")}</p></div>
  if (!draft || !saved || catalog.state.kind !== "ready") return <div className="ag-page"><Loaded resource={catalog.state} reload={catalog.reload}>{() => null}</Loaded></div>

  const zorel = agent ? isZorel(agent) : false
  const isNew = !agent
  const accountsList = catalog.state.data.accounts
  const termsAccepted = accepted || (prefs.state.kind === "ready" ? prefs.state.data.failoverTermsAcceptedAt !== null : undefined)
  const pending = termsPending({ model: draft.model, accountId: draft.accountId }, draft.backups, accountsList, termsAccepted ?? true)
  const tab: Tab = ((): Tab => {
    const asked = params.get("tab") as Tab | null
    const shown = tabsShown(isNew, zorel)
    return asked && shown.includes(asked) ? asked : isNew ? "profile" : "work"
  })()
  const position = agent ? all.indexOf(agent) : all.length
  const only = all.filter(isTeammate).length <= 1 && (!agent || agent.archivedAt === null)
  const names = (aid: string) => all.find((a) => a.id === aid)?.name ?? t("usedBy.removedAgent")
  const home = agent ? agent.projectId : project

  const discard = () => { setDraft(saved); setError(null) }
  const save = async () => {
    if (busy || !canSave(draft, busy, pending)) return
    setBusy(true)
    setError(null)
    try {
      const payload = draftPayload(draft, zorel)
      const teamsChanged = JSON.stringify([...draft.teams].sort()) !== JSON.stringify([...saved.teams].sort())
      if (agent) {
        await engine.agents.update(agent.id, { ...payload, ...(teamsChanged && !zorel ? { teamIds: draft.teams } : {}) })
        // What the engine trims is what is saved now: the draft matches it, so it no longer reads as changed.
        if (!zorel) setDraft({ ...draft, name: draft.name.trim(), title: draft.title.trim(), description: draft.description.trim() })
        teams.reload()
      } else {
        const made = await engine.agents.create({ ...(payload as Required<ReturnType<typeof draftPayload>>), projectId: project, ...(draft.teams.length > 0 ? { teamIds: draft.teams } : {}) } as never)
        kept.delete(key)
        navigate(`/agents/${made.id}`)
      }
    } catch (e) {
      setError(refusal(e, t("agent.saveFailed")))
    } finally {
      setBusy(false)
    }
  }
  const talk = async () => {
    if (!agent) return
    const direct = chats.state.kind === "ready" ? directChat(chats.state.data, agent) : undefined
    try {
      const chat = direct ?? (await engine.agents.createChat(agent))
      navigate(`/chat/${chat.id}`)
    } catch (e) {
      setError(refusal(e, t("agent.saveFailed")))
    }
  }

  const projectName = projects.state.kind === "ready" ? projects.state.data.find((p) => p.id === home)?.name : undefined
  const subtitle = zorel ? t("agents.zorelDescription") : projectName ? t("agent.of", { project: projectName }) : t("agent.globalHint")
  const menu: MenuEntry[] = agent && !zorel ? [{ id: "export", label: t("agent.export") }, ...(only ? [{ id: "last", label: t("agent.lastAgent"), disabled: true }] : [{ id: "archive", label: agent.archivedAt ? t("agent.restoreArchived") : t("agent.archive") }, { id: "delete", label: t("agent.deleteAction"), danger: true }])] : []
  const onMenu = (action: string) => {
    if (!agent) return
    if (action === "export") exportAgent(agent)
    else if (action === "archive") engine.agents.update(agent.id, { archived: agent.archivedAt === null }).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))
    else if (action === "delete") setConfirmDelete(true)
  }

  const profile = <ProfileTab agent={agent} position={position} draft={draft} setDraft={setDraft} changed={changed} zorel={zorel} catalog={catalog.state.data} teams={teamList} home={home} terms={{ accepted: termsAccepted, pending, onAccepted: () => { setAccepted(true); prefs.reload() } }} />
  const panels: Record<Tab, React.ReactNode> = {
    work: agent && <WorkTab agent={agent} statuses={statuses} />,
    profile,
    tools: <AccessTab draft={draft} setDraft={setDraft} home={home} agentId={agent?.id ?? null} />,
    memory: agent && <MemoryTab agent={agent} team={all} chats={chats.state.kind === "ready" ? chats.state.data : []} />,
    activity: agent && <ActivityTab agent={agent} names={names} onRestored={() => kept.delete(key)} />
  }

  const dirty = isNew || changed
  return (
    <div className="ag-page">
      {/* The tabs live in the top bar, beside the agent's name (as in the design). */}
      <TopBar title={`${t("agents.title")} / ${agent ? agent.name : draft.name.trim() || t("agent.newTitle")}`}>
        <Segmented role="tabs"
          label={t("agent.tabsLabel", { name: agent?.name ?? t("agent.newTitle") })}
          options={tabsShown(isNew, zorel).map((id) => ({ id, label: LABELS[id]() }))}
          value={tab}
          onChange={(next) => { const p = new URLSearchParams(params); p.set("tab", next); setParams(p, { replace: true }) }}
        />
      </TopBar>
      <div className="zr-card ag-card-head">
        <AgentFace color={agent?.color} position={position} size={44} />
        <div className="ag-grow">
          <h1>{agent ? agent.name : draft.name.trim() || t("agent.newTitle")}</h1>
          <span className="ag-status">{!zorel && <span className="ag-dot" aria-hidden />}{subtitle}</span>
        </div>
        {dirty && agent && (<><span className="ag-hint">{t("agent.unsaved")}</span><Button variant="ghost" size="sm" onPress={discard}>{t("agent.discard")}</Button></>)}
        {menu.length > 0 && <Menu trigger={<IconButton icon={MoreHorizontal} label={t("common.more")} variant="secondary" />} items={menu} onAction={onMenu} />}
        {agent && !zorel && <Button size="sm" onPress={() => navigate(`/usage?agent=${agent.id}`)}>{t("usage.title")}</Button>}
        {dirty ? (
          <Button variant="primary" size="sm" isDisabled={!canSave(draft, busy, pending)} onPress={() => void save()}>{agent ? t("common.save") : t("agent.create")}</Button>
        ) : (
          <Button variant="primary" size="sm" onPress={() => void talk()}>{t("agent.work.talk", { name: agent?.name ?? "" })}</Button>
        )}
      </div>
      {error && <p className="ag-error" role="alert">{error}</p>}
      {agent?.archivedAt != null && (
        <div className="zr-card" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <strong>{t("agent.archivedTitle")}</strong>
          <span className="ag-hint">{t("agent.archivedBody")}</span>
          <div><Button size="sm" onPress={() => engine.agents.update(agent.id, { archived: false }).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))}><Check size={14} aria-hidden />{t("agent.restoreArchived")}</Button></div>
        </div>
      )}
      <div role="tabpanel" className="ag-panel">{panels[tab]}</div>
      {confirmDelete && agent && (
        <Confirm isOpen title={t("agent.deleteTitle", { name: agent.name })} body={t("agent.deleteBody")} action={t("agent.deleteAction")} onClose={() => setConfirmDelete(false)} onConfirm={() => void engine.agents.remove(agent.id).then(() => navigate("/agents"), (e: unknown) => setError(refusal(e, t("agent.saveFailed"))))} />
      )}
    </div>
  )
}
