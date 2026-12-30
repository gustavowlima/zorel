// An agent's page (the web app's agent.tsx), in tabs: Work (what it does now, Chat with it, its sessions), Profile (who it
// is, its teams, its model and backup models, its token limits, its instructions), Tools and access, Memory and skills,
// Activity (every saved version, any older one restorable, and its routines), Usage (its own figures, as the Usage page has them). Profile and access edit a draft that one Save
// (in the head) saves, with Discard; the limits, the colour, learning and skills apply at once. A new agent (the blank form,
// route "new") has the profile and the tools only, and Create makes it. Unsaved edits are kept per agent (or per new agent
// in a place), so leaving the page and coming back shows them again. ⋯ exports, archives or deletes it (never the last).
import { t } from "@zorel/i18n"
import { AgentFace, Button, Card, IconButton, Menu, Page as Screen, Segmented, type MenuEntry } from "@zorel/ui"
import { Check, CommentIcon, More } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { useNavigate, useParams, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { AccessTab } from "./access-tab"
import { ActivityTab } from "./activity-tab"
import { placeInProject, useModelCatalog, useStatuses } from "./data"
import { MemoryTab } from "./memory-tab"
import { ProfileTab } from "./profile-tab"
import { AgentUsage } from "../usage/agent-usage"
import { blankDraft, canSave, directChat, type Draft, draftChanged, draftKey, draftPayload, isTeammate, placesOf, savedDraft, termsPending } from "./rules"
import { placesText } from "./where-menu"
import { exportAgent } from "./transfer"
import { Confirm, Dot, ErrorText, Hint, Lead, refusal } from "./ui"
import { Loaded } from "../../components/loaded"
import { Crumbs } from "../../shell/crumbs"
import { TopBar } from "../../shell/top-bar"

export type Tab = "profile" | "tools" | "memory" | "activity" | "usage"
const LABELS: Record<Tab, () => string> = { profile: () => t("agent.tabs.profile"), tools: () => t("agent.tabs.tools"), memory: () => t("agent.tabs.memory"), activity: () => t("agent.tabs.activity"), usage: () => t("usage.title") }

/** The tabs a page shows: profile comes first; a new agent has its profile and its tools only. */
const tabsShown = (isNew: boolean): Tab[] => (isNew ? ["profile", "tools"] : ["profile", "tools", "memory", "activity", "usage"])

/** The page's own spacing over Page: its blocks sit 10px apart (`!`: Page's legacy rule is unlayered; drop it when Page moves to utilities). */
const SCREEN = "@container gap-2.5!"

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
  // A new agent made from a project's page goes into its crew (spec 041).
  const project = agent ? null : (params.get("project") ?? null)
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
  }, [saved])
  const changed = draft && saved ? draftChanged(draft, saved) : false
  useEffect(() => {
    if (!draft) return
    if (changed && (id !== null || draft.name.trim() !== "")) kept.set(key, draft)
    else kept.delete(key)
  }, [draft, changed, id, key])

  if (id && !agent) return <Screen className={SCREEN}><Lead>{t("agents.empty")}</Lead></Screen>
  if (!draft || !saved || catalog.state.kind !== "ready") return <Screen className={SCREEN}><Loaded resource={catalog.state} reload={catalog.reload}>{() => null}</Loaded></Screen>

  const isNew = !agent
  const accountsList = catalog.state.data.accounts
  const termsAccepted = accepted || (prefs.state.kind === "ready" ? prefs.state.data.failoverTermsAcceptedAt !== null : undefined)
  const pending = termsPending({ model: draft.model, accountId: draft.accountId }, draft.backups, accountsList, termsAccepted ?? true)
  const tab: Tab = ((): Tab => {
    const asked = params.get("tab") as Tab | null
    const shown = tabsShown(isNew)
    return asked && shown.includes(asked) ? asked : "profile"
  })()
  const position = agent ? all.indexOf(agent) : all.length
  const only = all.filter(isTeammate).length <= 1 && (!agent || agent.archivedAt === null)
  const names = (aid: string) => all.find((a) => a.id === aid)?.name ?? t("usedBy.removedAgent")
  const places = agent ? placesOf(agent.id, chats.state.kind === "ready" ? chats.state.data : [], projects.state.kind === "ready" ? projects.state.data : [], all, teamList) : undefined
  const homes = places ? places.projects.map((p) => p.id) : project ? [project] : []

  const discard = () => { setDraft(saved); setError(null) }
  const save = async () => {
    if (busy || !canSave(draft, busy, pending)) return
    setBusy(true)
    setError(null)
    try {
      const payload = draftPayload(draft)
      const teamsChanged = JSON.stringify([...draft.teams].sort()) !== JSON.stringify([...saved.teams].sort())
      if (agent) {
        await engine.agents.update(agent.id, { ...payload, ...(teamsChanged ? { teamIds: draft.teams } : {}) })
        // What the engine trims is what is saved now: the draft matches it, so it no longer reads as changed.
        setDraft({ ...draft, name: draft.name.trim(), title: draft.title.trim(), description: draft.description.trim() })
        teams.reload()
      } else {
        const made = await engine.agents.create({ ...(payload as Required<ReturnType<typeof draftPayload>>), ...(draft.teams.length > 0 ? { teamIds: draft.teams } : {}) } as never)
        if (project) await placeInProject(project, made.id)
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

  const subtitle = places ? placesText(places) : (projects.state.kind === "ready" && projects.state.data.find((p) => p.id === project)?.name) || t("agent.noPlaces")
  const menu: MenuEntry[] = agent ? [{ id: "export", label: t("agent.export") }, ...(only ? [{ id: "last", label: t("agent.lastAgent"), disabled: true }] : [{ id: "archive", label: agent.archivedAt ? t("agent.restoreArchived") : t("agent.archive") }, { id: "delete", label: t("agent.deleteAction"), danger: true }])] : []
  const onMenu = (action: string) => {
    if (!agent) return
    if (action === "export") exportAgent(agent)
    else if (action === "archive") engine.agents.update(agent.id, { archived: agent.archivedAt === null }).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))
    else if (action === "delete") setConfirmDelete(true)
  }

  const profile = <ProfileTab agent={agent} position={position} draft={draft} setDraft={setDraft} changed={changed} catalog={catalog.state.data} teams={teamList} terms={{ accepted: termsAccepted, pending, onAccepted: () => { setAccepted(true); prefs.reload() } }} />
  const panels: Record<Tab, React.ReactNode> = {
    profile,
    tools: <AccessTab draft={draft} setDraft={setDraft} homes={homes} agentId={agent?.id ?? null} />,
    memory: agent && <MemoryTab agent={agent} team={all} chats={chats.state.kind === "ready" ? chats.state.data : []} />,
    activity: agent && <ActivityTab agent={agent} statuses={statuses} names={names} onRestored={() => kept.delete(key)} />,
    usage: agent && <AgentUsage agentId={agent.id} />
  }

  const dirty = isNew || changed
  return (
    <Screen className={SCREEN}>
      <TopBar title={`${t("agents.title")} / ${agent ? agent.name : draft.name.trim() || t("agent.newTitle")}`} back={{ label: t("mobile.chat.back", { place: t("agents.title") }), onPress: () => navigate("/agents") }} crumbs={<Crumbs><Crumbs.Link onPress={() => navigate("/agents")}>{t("agents.title")}</Crumbs.Link><Crumbs.Current as="span">{agent ? agent.name : draft.name.trim() || t("agent.newTitle")}</Crumbs.Current></Crumbs>}>
        {/* biome-ignore lint/a11y/useValidAriaRole: `role` is Segmented's own variant prop ("tabs" picks the tab-strip rendering), not an ARIA role attribute. */}
        <Segmented role="tabs"
          label={t("agent.tabsLabel", { name: agent?.name ?? t("agent.newTitle") })}
          options={tabsShown(isNew).map((id) => ({ id, label: LABELS[id]() }))}
          value={tab}
          onChange={(next) => { const p = new URLSearchParams(params); p.set("tab", next); setParams(p, { replace: true }) }}
        />
        {dirty && agent && (<><Hint as="span" className="whitespace-nowrap @max-[960px]/topbar:hidden">{t("agent.unsaved")}</Hint><Button onPress={discard}>{t("agent.discard")}</Button></>)}
        {menu.length > 0 && <Menu trigger={<IconButton icon={More} label={t("common.more")} variant="secondary" size="md" iconSize={16} className="phone:bg-transparent" />} items={menu} onAction={onMenu} />}
        {dirty ? (
          <Button variant="primary" isDisabled={!canSave(draft, busy, pending)} onPress={() => void save()}>{agent ? t("common.save") : t("agent.create")}</Button>
        ) : (
          <Button variant="primary" onPress={() => void talk()}><CommentIcon size={16} aria-hidden className="hidden phone:block" />{t("agent.work.talk", { name: agent?.name ?? "" })}</Button>
        )}
      </TopBar>
      <div className="flex flex-wrap items-center gap-4 pt-1 pb-5.5">
        <AgentFace name={agent ? agent.name : draft.name} color={agent ? agent.color : draft.color} position={position} size={56} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="m-0 text-metric leading-metric font-semibold [overflow-wrap:anywhere] phone:sr-only">{agent ? agent.name : draft.name.trim() || t("agent.newTitle")}</h1>
          <span className="flex items-center gap-1.5 text-body-sm text-fg-muted">{agent && <Dot />}{agent?.title ? `${agent.title} · ${subtitle}` : subtitle}</span>
        </div>
      </div>
      {error && <ErrorText role="alert">{error}</ErrorText>}
      {agent?.archivedAt != null && (
        <Card className="flex flex-col gap-1">
          <strong className="font-medium">{t("agent.archivedTitle")}</strong>
          <Hint as="span">{t("agent.archivedBody")}</Hint>
          <div><Button size="sm" onPress={() => engine.agents.update(agent.id, { archived: false }).catch((e: unknown) => setError(refusal(e, t("agent.saveFailed"))))}><Check size={16} aria-hidden />{t("agent.restoreArchived")}</Button></div>
        </Card>
      )}
      <div role="tabpanel" className="ag-panel flex min-w-0 flex-col gap-7 [&_.zr-section-title]:text-lead [&_.zr-section-title]:leading-lead [&_.zr-section-title]:text-fg">{panels[tab]}</div>
      {confirmDelete && agent && (
        <Confirm isOpen title={t("agent.deleteTitle", { name: agent.name })} body={t("agent.deleteBody")} action={t("agent.deleteAction")} onClose={() => setConfirmDelete(false)} onConfirm={() => void engine.agents.remove(agent.id).then(() => navigate("/agents"), (e: unknown) => setError(refusal(e, t("agent.saveFailed"))))} />
      )}
    </Screen>
  )
}
