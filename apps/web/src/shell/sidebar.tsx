// The sidebar (GPUI screens/sidebar.rs): the mark, the fold and search buttons, the places, then Projects (each with its
// chats) and loose Chats (channels), in the web's order: whose turn it is first (waiting for you, then working), then
// chats never placed by hand by latest activity, then the placed ones. Five chats per group until "Show more"; the open
// chat always shows. Folded (Mod+B, or a narrow window) it is a rail of the places. Its folded state, open projects and
// closed sections are remembered (prefs.ts). Keyboard: the places and the lists are two trees, each one Tab stop.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, ConfirmDialog, IconButton, Menu, Tooltip } from "@zorel/ui"
import { ChevronDown, Ellipsis as MoreIcon, MessageCircle, PanelLeftClose, PanelLeftOpen, Plus, Search } from "lucide-react"
import { type ReactNode, useCallback, useMemo, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { engine } from "../engine"
import { BrandMark } from "./brand-mark"
import { ChannelNewDialog } from "./channel-new"
import { agentName, chatDetail, chatTitle, statusLabel } from "./labels"
import { chatOf, homeProjectOf, paths, PLACES, placeOf } from "./navigation"
import { faceState, flip, lifted, mergePlaces, ordered, setMember } from "./order"
import { LOCAL_PLACES, NewWorkspaceDialog, PlaceSwitcher } from "./places"
import { updatePrefs, usePrefs } from "./prefs"
import { PauseButton, SidebarFoot, usePaused } from "./sidebar-foot"
import { NewProjectDialog, RenameChatDialog } from "./shell-dialogs"
import { useShortcutLabel } from "./shortcuts"
import { useShell } from "./store"
import type { Agent, Chat, Project, Statuses } from "./types"
import { type TreeItem, useNavTree } from "./use-nav-tree"
import { useReorder } from "./use-reorder"

const VISIBLE = 5
const LOOSE = "chats"

type Dialog =
  | { kind: "rename"; chat: Chat }
  | { kind: "deleteChat"; chat: Chat }
  | { kind: "deleteProject"; project: Project }
  | { kind: "newProject" }
  | { kind: "channel"; projectId: string | null }
  | { kind: "workspace" }

/** The face of the agent who worked last (the status's, else the lead): the chat's mark. */
function ChatMark({ chat, statuses, agents }: { chat: Chat; statuses: Statuses; agents: readonly Agent[] }) {
  const status = statuses.get(chat.id)
  const id = status?.agentId ?? chat.agentIds[0]
  const index = agents.findIndex((a) => a.id === id)
  const state = faceState(status)
  return (
    <span className="sh-mark" data-state={state}>
      {index >= 0 ? <AgentFace name={agents[index]!.name} color={agents[index]!.color} position={index} size={26} working={state === "working"} /> : <MessageCircle size={18} aria-hidden />}
      {state !== "idle" && <i className="sh-mark-dot" aria-hidden />}
    </span>
  )
}

export function Sidebar({ onPalette, folded: foldedProp }: { onPalette: () => void; folded: boolean }) {
  const { chats, projects, agents, models, statuses, pending } = useShell()
  const prefs = usePrefs()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [dialog, setDialog] = useState<Dialog>()
  const [showAll, setShowAll] = useState<readonly string[]>([])
  const folded = foldedProp
  const openChat = chatOf(pathname)
  const openProject = homeProjectOf(pathname, search)
  const place = placeOf(pathname, search)

  const status = useMemo(() => lifted(chats, statuses), [chats, statuses])
  const top = useMemo(() => chats.filter((c) => !c.parentId), [chats])

  const commit = useCallback((group: string, ids: string[]) => {
    const failed = (e: unknown) => console.warn(`the order of ${group} was not saved`, e)
    if (group === "places") updatePrefs(() => ({ places: ids }))
    else if (group === "projects") engine.workspaces.reorderProjects(ids).catch(failed)
    else engine.workspaces.reorderChats(group === LOOSE ? null : group, ids).catch(failed)
  }, [])
  const reorder = useReorder(commit)

  const placeOrder = reorder.display("places", mergePlaces(prefs.places, PLACES.map((p) => p.id)))
  const shownProjects = reorder.display("projects", projects.map((p) => p.id))
  const projectList = shownProjects.flatMap((id) => projects.filter((p) => p.id === id))

  // A group's chats in the order shown, the first five and the open one, and how many stay hidden.
  const groupOf = (key: string, members: readonly Chat[]) => {
    const natural = ordered(members, status)
    const order = reorder.display(key, natural.map((c) => c.id))
    const sorted = order.flatMap((id) => natural.filter((c) => c.id === id))
    const all = showAll.includes(key)
    const visible = sorted.filter((c, i) => all || i < VISIBLE || c.id === openChat)
    return { total: sorted.length, visible, hidden: sorted.length - visible.length, all }
  }
  const countOf = (members: readonly Chat[], state: "waiting" | "running") => members.filter((c) => status.get(c.id)?.state === state).length

  const projectChats = (id: string) => top.filter((c) => c.projectId === id)
  const loose = top.filter((c) => c.projectId === null)
  const closed = (key: string) => prefs.collapsedSections.includes(key)
  const projectsOpen = !closed("projects")
  const looseOpen = !closed(LOOSE)
  const isExpanded = (p: Project) =>
    prefs.expandedProjects.includes(p.id) || openProject === p.id || chats.some((c) => c.id === openChat && c.projectId === p.id)

  // ----- the two trees' items, in visual order -----
  const placeItems: TreeItem[] = [
    ...(folded ? [{ id: "search-rail", label: t("nav.searchOrGo") }] : []),
    ...placeOrder.flatMap((id) => PLACES.filter((p) => p.id === id).map((p) => ({ id, label: t(p.label), group: "places" })))
  ]
  const listItems: TreeItem[] = []
  const groupItems = (key: string, g: ReturnType<typeof groupOf>, parent: string) => {
    for (const c of g.visible) listItems.push({ id: `chat-${c.id}`, label: chatTitle(c), parent, group: key })
    if (g.total > VISIBLE) listItems.push({ id: `more-${key}`, label: g.all ? t("nav.showLess") : t("nav.showMore", { count: g.hidden }), parent })
  }
  const projectGroups = projectList.map((p) => {
    const members = projectChats(p.id)
    return { project: p, members, group: groupOf(p.id, members), expanded: isExpanded(p) }
  })
  const looseGroup = groupOf(LOOSE, loose)
  if (!folded) {
    listItems.push({ id: "section-projects", label: t("nav.projects"), folder: { open: projectsOpen } })
    if (projectsOpen)
      for (const g of projectGroups) {
        listItems.push({ id: `project-${g.project.id}`, label: g.project.name, parent: "section-projects", folder: { open: g.expanded }, group: "projects" })
        if (g.expanded) groupItems(g.project.id, g.group, `project-${g.project.id}`)
      }
    listItems.push({ id: `section-${LOOSE}`, label: t("nav.channels"), folder: { open: looseOpen } })
    if (looseOpen) groupItems(LOOSE, looseGroup, `section-${LOOSE}`)
  }

  const fold = (id: string, open: boolean) => {
    if (id.startsWith("section-")) updatePrefs((p) => ({ collapsedSections: setMember(p.collapsedSections, id.slice(8), !open) }))
    else updatePrefs((p) => ({ expandedProjects: setMember(p.expandedProjects, id.slice(8), open) }))
  }
  const openMenu = (id: string) => document.querySelector<HTMLElement>(`[data-more="${CSS.escape(id)}"]`)?.click()
  const onReorder = (id: string, down: boolean, items: readonly TreeItem[]) => {
    const group = items.find((i) => i.id === id)?.group
    if (!group) return
    reorder.step(group, group === "places" || group === "projects" ? id.replace(/^project-/, "") : id.replace(/^chat-/, ""), down)
  }
  const placesNav = useNavTree({ items: placeItems, current: place, onReorder: (id, down) => onReorder(id, down, placeItems) })
  const listsNav = useNavTree({
    items: listItems,
    current: openChat ? `chat-${openChat}` : openProject ? `project-${openProject}` : undefined,
    onFold: fold,
    onReorder: (id, down) => onReorder(id, down, listItems),
    onMenu: (id) => (id.startsWith("section-") ? (id === "section-projects" ? setDialog({ kind: "newProject" }) : navigate(paths.home())) : openMenu(id))
  })

  const pause = usePaused()
  const keycap = useShortcutLabel()
  const searchLabel = `${t("nav.searchOrGo")} (${keycap("palette")})`
  const toggleFold = () => updatePrefs((p) => ({ sidebarFolded: !p.sidebarFolded }))
  const goChat = (c: Chat) => navigate(paths.chat(c.id))
  const closeDialog = () => setDialog(undefined)
  const goHomeAfterDelete = (match: boolean) => match && navigate(paths.home())

  // ----- rows -----
  const chatRow = (c: Chat, level: number, group: string) => {
    const s = status.get(c.id)
    const label = s ? statusLabel(s, agents) : ""
    const at = Math.max(c.lastAt ?? c.createdAt, s?.updatedAt ?? 0)
    const state = faceState(s)
    const active = openChat === c.id
    const id = `chat-${c.id}`
    return (
      <div
        key={id}
        {...listsNav.row(id)}
        {...reorder.dragProps(group, c.id)}
        aria-level={level}
        aria-current={active ? "page" : undefined}
        title={chatDetail(c, agents, models)}
        className="sh-row sh-chat"
        data-active={active || undefined}
        data-emphasis={state === "waiting" || undefined}
        data-lifted={reorder.dragging === c.id || undefined}
        onClick={() => goChat(c)}
        onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
      >
        <ChatMark chat={c} statuses={status} agents={agents} />
        <span className="sh-row-text">
          <span className="sh-row-title">{chatTitle(c)}</span>
          {label && <span className="sh-row-detail" data-tone={state}>{label}</span>}
        </span>
        {s?.unread && state === "idle" && <i className="sh-unread" role="img" aria-label={t("notifications.unread")} />}
        <span className="sh-row-age">{formatAge(at)}</span>
        <Menu
          trigger={<IconButton icon={MoreIcon} label={t("nav.moreFor", { name: chatTitle(c) })} excludeFromTabOrder className="sh-more" data-more={id} />}
          items={[
            { id: "open", label: t("common.open") },
            { id: "rename", label: t("common.rename") },
            { id: "delete", label: t("common.delete"), danger: true }
          ]}
          onAction={(a) => (a === "open" ? goChat(c) : a === "rename" ? setDialog({ kind: "rename", chat: c }) : setDialog({ kind: "deleteChat", chat: c }))}
        />
      </div>
    )
  }

  const moreRow = (key: string, g: ReturnType<typeof groupOf>, level: number) =>
    g.total > VISIBLE && (
      <div key={`more-${key}`} {...listsNav.row(`more-${key}`)} aria-level={level} className="sh-row sh-more-row" onClick={() => setShowAll((a) => flip(a, key))}>
        <span className="sh-row-title">{g.all ? t("nav.showLess") : t("nav.showMore", { count: g.hidden })}</span>
      </div>
    )

  const section = (key: string, label: string, open: boolean, waiting: number, add: ReactNode) => (
    <div key={`section-${key}`} {...listsNav.row(`section-${key}`)} aria-level={1} aria-expanded={open} className="sh-row sh-section" onClick={() => fold(`section-${key}`, !open)} title={key === LOOSE ? t("nav.chatsHint") : undefined}>
      <span className="sh-row-title">{label}</span>
      {!open && waiting > 0 && <span className="sh-waiting">{t("nav.waitingIn", { count: waiting })}</span>}
      <ChevronDown size={16} strokeWidth={1.6} aria-hidden className="sh-chevron" data-open={open || undefined} />
      {add}
    </div>
  )

  const projectsWaiting = projectGroups.reduce((n, g) => n + countOf(g.members, "waiting"), 0)

  return (
    <aside className="sh-side" data-folded={folded || undefined}>
      <div className="sh-side-head" data-tauri-drag-region>
        {!folded && (
          <>
            <span className="sh-brand"><BrandMark className="sh-brand-mark" />{t("app.name")}</span>
            <Tooltip text={searchLabel}>
              <IconButton icon={Search} label={searchLabel} onPress={onPalette} />
            </Tooltip>
            <PauseButton paused={pause.paused} onToggle={pause.toggle} />
          </>
        )}
        <IconButton icon={folded ? PanelLeftOpen : PanelLeftClose} label={t(folded ? "nav.showSidebar" : "nav.hideSidebar", { key: keycap("sidebar") })} onPress={toggleFold} />
      </div>

      <nav aria-label={t("nav.label")}>
      <div aria-label={t("nav.label")} {...placesNav.tree} className="sh-places">
        {folded && (
          <div {...placesNav.row("search-rail")} aria-level={1} aria-label={t("nav.searchOrGo")} title={t("nav.searchOrGo")} className="sh-row sh-place-row" onClick={onPalette}>
            <Search size={16} strokeWidth={1.6} aria-hidden />
          </div>
        )}
        {placeOrder.map((id) => {
          const p = PLACES.find((x) => x.id === id)
          if (!p) return null
          const Icon = p.icon
          const count = id === "nav-inbox" && pending > 0 ? pending : 0
          const label = t(p.label)
          return (
            <div
              key={id}
              {...placesNav.row(id)}
              {...reorder.dragProps("places", id)}
              aria-level={1}
              aria-current={place === id ? "page" : undefined}
              aria-label={folded ? (count ? `${label}, ${count}` : label) : undefined}
              title={folded ? label : undefined}
              className="sh-row sh-place-row"
              data-active={place === id || undefined}
              data-lifted={reorder.dragging === id || undefined}
              onClick={() => navigate(p.path === "" ? paths.home() : `/${p.path}`)}
            >
              <Icon size={16} strokeWidth={1.6} aria-hidden />
              {!folded && <span className="sh-row-title">{label}</span>}
              {count > 0 && <span className="sh-count" data-place data-rail={folded || undefined}>{count}</span>}
            </div>
          )
        })}
      </div>
      </nav>

      {!folded && (
        <div aria-label={t("nav.listsLabel")} {...listsNav.tree} className="sh-lists">
          {section("projects", t("nav.projects"), projectsOpen, projectsWaiting, <IconButton icon={Plus} label={t("nav.newProject")} excludeFromTabOrder onPress={() => setDialog({ kind: "newProject" })} />)}
          {projectsOpen && (
            <>
              {projects.length === 0 && <p className="sh-empty">{t("nav.emptyProjects")}</p>}
              {projectGroups.map(({ project: p, members, group, expanded }) => {
                const id = `project-${p.id}`
                const waiting = countOf(members, "waiting")
                const running = countOf(members, "running")
                return (
                  <div key={p.id} className="sh-block">
                    <div
                      {...listsNav.row(id)}
                      {...reorder.dragProps("projects", p.id)}
                      aria-level={2}
                      aria-expanded={expanded}
                      aria-current={openProject === p.id ? "page" : undefined}
                      className="sh-row sh-project"
                      data-active={openProject === p.id || undefined}
                      data-lifted={reorder.dragging === p.id || undefined}
                      onClick={() => updatePrefs((x) => ({ expandedProjects: flip(x.expandedProjects, p.id) }))}
                      onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
                    >
                      <ChevronDown size={16} strokeWidth={1.6} aria-hidden className="sh-chevron" data-open={expanded || undefined} />
                      <span className="sh-row-title">{p.name}</span>
                      {waiting > 0 ? (
                        <span className="sh-waiting" aria-label={t("nav.waitingIn", { count: waiting })}>{waiting}</span>
                      ) : running > 0 ? (
                        <span className="sh-ring" role="img" aria-label={t("nav.runningIn", { count: running })} />
                      ) : (
                        <span className="sh-row-age">{members.length}</span>
                      )}
                      <IconButton icon={Plus} label={t("nav.newChatIn", { name: p.name })} excludeFromTabOrder className="sh-more" onPress={() => navigate(paths.home(p.id))} />
                      <Menu
                        trigger={<IconButton icon={MoreIcon} label={t("nav.moreFor", { name: p.name })} excludeFromTabOrder className="sh-more" data-more={id} />}
                        items={[
                          { id: "overview", label: t("project.overview") },
                          { id: "new", label: t("nav.newChatIn", { name: p.name }) },
                          { id: "delete", label: t("project.deleteAction"), danger: true }
                        ]}
                        onAction={(a) => (a === "overview" ? navigate(paths.project(p.id)) : a === "new" ? navigate(paths.home(p.id)) : setDialog({ kind: "deleteProject", project: p }))}
                      />
                    </div>
                    {expanded && (
                      <>
                        {group.visible.map((c) => chatRow(c, 3, p.id))}
                        {moreRow(p.id, group, 3)}
                      </>
                    )}
                  </div>
                )
              })}
            </>
          )}
          {section(LOOSE, t("nav.channels"), looseOpen, countOf(loose, "waiting"), <IconButton icon={Plus} label={t("channel.new")} excludeFromTabOrder onPress={() => setDialog({ kind: "channel", projectId: null })} />)}
          {looseOpen && (
            <>
              {loose.length === 0 && <p className="sh-empty">{t("nav.noChannels")}</p>}
              {looseGroup.visible.map((c) => chatRow(c, 2, LOOSE))}
              {moreRow(LOOSE, looseGroup, 2)}
            </>
          )}
        </div>
      )}
      {folded && <div className="sh-grow" />}

      <SidebarFoot
        folded={folded}
        place={<PlaceSwitcher places={LOCAL_PLACES} folded={folded} onNew={() => setDialog({ kind: "workspace" })} />}
        paused={pause.paused}
        onTogglePause={pause.toggle}
        onUsage={() => navigate(paths.usage)}
        onSettings={() => navigate(paths.settings)}
      />

      {dialog?.kind === "rename" && <RenameChatDialog chatId={dialog.chat.id} title={dialog.chat.title} onClose={closeDialog} onDone={closeDialog} />}
      {dialog?.kind === "deleteChat" && (
        <ConfirmDialog
          title={t("chat.deleteTitle")}
          body={t("chat.deleteBody")}
          action={t("common.delete")}
          cancel={t("common.cancel")}
          isOpen
          onCancel={closeDialog}
          onConfirm={() => {
            const id = dialog.chat.id
            closeDialog()
            goHomeAfterDelete(openChat === id)
            engine.workspaces.removeChat(id).catch((e: unknown) => console.warn("the chat was not deleted", e))
          }}
        />
      )}
      {dialog?.kind === "deleteProject" && (
        <ConfirmDialog
          title={t("project.deleteTitle", { name: dialog.project.name })}
          body={t("project.deleteBody")}
          action={t("project.deleteAction")}
          cancel={t("common.cancel")}
          isOpen
          onCancel={closeDialog}
          onConfirm={() => {
            const id = dialog.project.id
            closeDialog()
            // Anywhere inside it (its home, its page, one of its chats): those go with it.
            goHomeAfterDelete(openProject === id || pathname === paths.project(id) || chats.some((c) => c.id === openChat && c.projectId === id))
            engine.workspaces.removeProject(id).catch((e: unknown) => console.warn("the project was not deleted", e))
          }}
        />
      )}
      {dialog?.kind === "newProject" && <NewProjectDialog onClose={closeDialog} onCreated={(id) => (closeDialog(), navigate(paths.project(id)))} />}
      {dialog?.kind === "channel" && <ChannelNewDialog projectId={dialog.projectId} onClose={closeDialog} onOpened={(id) => (closeDialog(), navigate(paths.chat(id)))} />}
      {dialog?.kind === "workspace" && <NewWorkspaceDialog places={LOCAL_PLACES} onClose={closeDialog} />}
    </aside>
  )
}

