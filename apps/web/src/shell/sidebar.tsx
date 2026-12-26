// The sidebar (GPUI screens/sidebar.rs): the mark, the fold and search buttons, the places, then Projects (each with its
// chats) and loose Chats (channels), in the web's order: whose turn it is first (waiting for you, then working), then
// chats never placed by hand by latest activity, then the placed ones. Five chats per group until "Show more"; the open
// chat always shows. Folded (Mod+., or a narrow window) it is a rail of the places. Its folded state, open projects and
// closed sections are remembered (prefs.ts). Keyboard: the places and the lists are two trees, each one Tab stop.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, ConfirmDialog, IconButton, Menu, Tooltip, cx } from "@zorel/ui"
import { ChevronDown, More, CommentIcon, PanelLeft, Plus, Search } from "@zorel/icons"
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { engine } from "../engine"
import { BrandMark } from "./brand-mark"
import { ChannelNewDialog } from "./channel-new"
import { agentName, chatDetail, chatTitle, statusLabel } from "./labels"
import { chatOf, homeProjectOf, paths, PLACES, placeOf } from "./navigation"
import { faceState, flip, lifted, mergePlaces, ordered, setMember } from "./order"
import { LOCAL_PLACES, NewWorkspaceDialog, PlaceSwitcher } from "./places"
import { getPrefs, updatePrefs, usePrefs } from "./prefs"
import { ActiveMarker, RowDetail, RowEnd, RowText, RowTitle } from "./row-parts"
import { GLYPH, rowStyles } from "./row-styles"
import { type PauseState, PauseButton, SidebarFoot } from "./sidebar-foot"
import { NewProjectDialog, RenameChatDialog } from "./shell-dialogs"
import { useShortcutLabel } from "./shortcuts"
import { useShell } from "./store"
import type { Agent, Chat, Project, Statuses } from "./types"
import { type TreeItem, useNavTree } from "./use-nav-tree"
import { useReorder } from "./use-reorder"

// A row's controls; their corner is concentric with the row's.
const ROW_TOOL = "flex-none rounded-inset text-fg-muted"
// A badge at the end of a row: how many chats wait for you in a collapsed group (the section) or in a project.
const WAITING = "flex-none rounded-full px-0 text-center text-label leading-small font-semibold text-warning"

// The sidebar: 268px, 56px folded; the width eases and the screen follows. On macOS (overlay title bar) the window controls sit above its first row (the top padding).
const SIDE = "group/side flex min-h-0 w-67 flex-none flex-col overflow-hidden bg-frame px-3 py-2 tracking-[-0.01em] text-fg-secondary transition-[width,padding] duration-(--dur) ease-out data-[folded]:w-14 data-[folded]:items-center data-[folded]:px-1.5 [:root[data-titlebar=overlay]_&]:pt-10 motion-reduce:transition-none"
// Its first row: the mark, search, pause and the fold button (folded, the mark over the button); on macOS the controls sit above it, in the top padding.
const HEAD = "flex h-(--control-h) shrink-0 items-center gap-1 pl-2.5 data-[folded]:h-auto data-[folded]:flex-col data-[folded]:p-0"
// The first place starts where the screen's panel does: 8px + the head + 8px is the top bar's height.
const SCROLL = "min-h-0 w-full flex-1 overflow-y-auto overscroll-contain pt-2 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
const EMPTY = "m-0 flex min-h-8 items-center px-2.5 text-small text-fg-muted"

// Folding the sidebar: the labels that come back fade in.
const FADE = "animate-[zr-fade_var(--dur)_ease-out]"

const VISIBLE = 5
const LOOSE = "chats"

type Dialog =
  | { kind: "rename"; chat: Chat }
  | { kind: "deleteChat"; chat: Chat }
  | { kind: "deleteProject"; project: Project }
  | { kind: "newProject" }
  | { kind: "channel"; projectId: string | null }
  | { kind: "workspace" }

/** The chevron of a section or a project: points right, turns down when open. */
function Chevron({ open }: { open: boolean }) {
  return <ChevronDown size={14} aria-hidden className="flex-none -rotate-90 text-fg-muted transition-transform duration-150 data-[open]:rotate-0 motion-reduce:transition-none" data-open={open || undefined} />
}

/** The face of the agent who worked last (the status's, else the lead): the chat's mark. */
function ChatMark({ chat, statuses, agents }: { chat: Chat; statuses: Statuses; agents: readonly Agent[] }) {
  const status = statuses.get(chat.id)
  const id = status?.agentId ?? chat.agentIds[0]
  const index = agents.findIndex((a) => a.id === id)
  const state = faceState(status)
  return (
    <span className="group/mark relative inline-flex size-5 flex-none items-center justify-center text-fg-muted" data-state={state}>
      {index >= 0 ? <AgentFace name={agents[index]!.name} color={agents[index]!.color} position={index} size={20} working={state === "working"} /> : <CommentIcon size={16} aria-hidden />}
      {state !== "idle" && <i className={cx("absolute -right-0.75 -bottom-0.75 size-2 rounded-full border-2 border-frame bg-accent", "group-data-[state=waiting]/mark:bg-warning group-data-[state=failed]/mark:bg-danger")} aria-hidden />}
    </span>
  )
}

export function Sidebar({ onPalette, folded: foldedProp, pause }: { onPalette: () => void; folded: boolean; pause: PauseState }) {
  const { loaded, failed, reload, chats, projects, agents, models, statuses, pending } = useShell()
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
  // Going to a project or to one of its chats opens it once; after that it folds like any other.
  const here = openProject ?? chats.find((c) => c.id === openChat)?.projectId
  // biome-ignore lint/correctness/useExhaustiveDependencies: openChat is the trigger: another chat of a folded project opens it again.
  useLayoutEffect(() => {
    if (here && !getPrefs().expandedProjects.includes(here)) updatePrefs((p) => ({ expandedProjects: setMember(p.expandedProjects, here, true) }))
  }, [here, openChat])

  // ----- the two trees' items, in visual order -----
  const placeItems: TreeItem[] = [
    ...(folded ? [{ id: "search-rail", label: t("nav.searchOrGo") }] : []),
    ...placeOrder.flatMap((id) => PLACES.filter((p) => p.id === id).map((p) => ({ id, label: t(p.label), group: "places" })))
  ]
  const listItems: TreeItem[] = []
  const groupItems = (key: string, g: ReturnType<typeof groupOf>, parent: string) => {
    for (const c of g.visible) listItems.push({ id: `chat-${c.id}`, label: chatTitle(c), parent, group: key })
    if (g.hidden > 0 || (g.all && g.total > VISIBLE)) listItems.push({ id: `more-${key}`, label: g.all ? t("nav.showLess") : t("nav.showMore", { count: g.hidden }), parent })
  }
  const projectGroups = projectList.map((p) => {
    const members = projectChats(p.id)
    return { project: p, members, group: groupOf(p.id, members), expanded: prefs.expandedProjects.includes(p.id) }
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
    current: here && !prefs.expandedProjects.includes(here) ? `project-${here}` : openChat ? `chat-${openChat}` : openProject ? `project-${openProject}` : undefined,
    onFold: fold,
    onReorder: (id, down) => onReorder(id, down, listItems),
    onMenu: (id) => (id.startsWith("section-") ? (id === "section-projects" ? setDialog({ kind: "newProject" }) : navigate(paths.home())) : openMenu(id))
  })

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
      // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
      // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
      <div
        key={id}
        {...listsNav.row(id)}
        {...reorder.dragProps(group, c.id)}
        aria-level={level}
        aria-current={active ? "page" : undefined}
        title={chatDetail(c, agents, models)}
        className={rowStyles({ kind: "chat" })}
        data-active={active || undefined}
        data-emphasis={state === "waiting" || undefined}
        data-lifted={reorder.dragging === c.id || undefined}
        onClick={() => goChat(c)}
        onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
      >
        {active && <ActiveMarker />}
        <ChatMark chat={c} statuses={status} agents={agents} />
        <RowText>
          <RowTitle className="group-data-[emphasis]/row:font-semibold group-data-[emphasis]/row:text-fg">{chatTitle(c)}</RowTitle>
          {label && <RowDetail tone={state} className="text-label leading-label">{label}</RowDetail>}
        </RowText>
        {s?.unread && state === "idle" && <i className="size-2 flex-none rounded-full bg-accent" role="img" aria-label={t("notifications.unread")} />}
        <RowEnd rest={formatAge(at)}>
          <Menu
            trigger={<IconButton icon={More} size="xs" iconSize={16} label={t("nav.moreFor", { name: chatTitle(c) })} excludeFromTabOrder className={ROW_TOOL} data-more={id} />}
            items={[
              { id: "open", label: t("common.open") },
              { id: "rename", label: t("common.rename") },
              { id: "delete", label: t("common.delete"), danger: true }
            ]}
            onAction={(a) => (a === "open" ? goChat(c) : a === "rename" ? setDialog({ kind: "rename", chat: c }) : setDialog({ kind: "deleteChat", chat: c }))}
          />
        </RowEnd>
      </div>
    )
  }

  const moreRow = (key: string, g: ReturnType<typeof groupOf>, level: number) =>
    (g.hidden > 0 || (g.all && g.total > VISIBLE)) && (
      // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
      // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
      <div key={`more-${key}`} {...listsNav.row(`more-${key}`)} aria-level={level} className={rowStyles({ kind: "more" })} onClick={() => setShowAll((a) => flip(a, key))}>
        <RowTitle>{g.all ? t("nav.showLess") : t("nav.showMore", { count: g.hidden })}</RowTitle>
      </div>
    )

  const section = (key: string, label: string, open: boolean, waiting: number, add: ReactNode) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
    <div key={`section-${key}`} {...listsNav.row(`section-${key}`)} aria-level={1} aria-expanded={open} className={cx(rowStyles({ kind: "section" }), FADE)} onClick={() => fold(`section-${key}`, !open)} title={key === LOOSE ? t("nav.chatsHint") : undefined}>
      <span className="flex min-w-0 flex-1 items-center gap-1">
        <RowTitle className="flex-none">{label}</RowTitle>
        <Chevron open={open} />
      </span>
      {!open && waiting > 0 && <span className={cx(WAITING, "min-w-0")}>{t("nav.waitingIn", { count: waiting })}</span>}
      {add}
    </div>
  )

  const projectsWaiting = projectGroups.reduce((n, g) => n + countOf(g.members, "waiting"), 0)

  return (
    // The bare region is the aside's own padding (on macOS, the strip around the window controls); the head is one all through.
    <aside className={SIDE} data-folded={folded || undefined} data-tauri-drag-region>
      <div className={HEAD} data-folded={folded || undefined} data-tauri-drag-region="deep">
        {folded ? (
          <span className="grid h-(--control-h) place-items-center text-fg" role="img" aria-label={t("app.name")}><BrandMark className="size-5" /></span>
        ) : (
          <>
            <span className={cx("inline-flex min-w-0 flex-1 items-center gap-2.5 text-lead font-bold tracking-[-0.02em] whitespace-nowrap text-fg", FADE)}><span className={GLYPH}><BrandMark className="size-4.5" /></span><span className="relative -top-px">{t("app.name")}</span></span>
            <Tooltip text={searchLabel}>
            <IconButton icon={Search} label={searchLabel} className={cx(FADE, "text-fg-secondary")} onPress={onPalette} />
            </Tooltip>
            <PauseButton paused={pause.paused} onToggle={pause.toggle} />
          </>
        )}
        <IconButton icon={PanelLeft} label={t(folded ? "nav.showSidebar" : "nav.hideSidebar", { key: keycap("sidebar") })} className="text-fg-secondary" onPress={toggleFold} />
      </div>

      <div className={SCROLL}>
        <nav aria-label={t("nav.label")} className="group-data-[folded]/side:flex group-data-[folded]/side:justify-center">
          {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (tree) comes from the `tree` spread of useNavTree, which the rule cannot see. */}
          <div aria-label={t("nav.label")} {...placesNav.tree} className="flex flex-col gap-0.5">
            {folded && (
              // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
              // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
              // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
              <div {...placesNav.row("search-rail")} aria-level={1} aria-label={t("nav.searchOrGo")} title={t("nav.searchOrGo")} className={rowStyles({ kind: "place" })} onClick={onPalette}>
                <span className={GLYPH}><Search size={18} aria-hidden /></span>
              </div>
            )}
            {placeOrder.map((id) => {
              const p = PLACES.find((x) => x.id === id)
              if (!p) return null
              const Icon = p.icon
              const label = t(p.label)
              return (
                // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
                // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
                // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
                <div
                  key={id}
                  {...placesNav.row(id)}
                  {...reorder.dragProps("places", id)}
                  aria-level={1}
                  aria-current={place === id ? "page" : undefined}
                  aria-label={folded ? label : undefined}
                  title={folded ? label : undefined}
                  className={rowStyles({ kind: "place" })}
                  data-active={place === id || undefined}
                  data-lifted={reorder.dragging === id || undefined}
                  onClick={() => navigate(p.path === "" ? paths.home() : `/${p.path}`)}
                >
                  {place === id && <ActiveMarker />}
                  <span className={cx(GLYPH, place === id && "text-accent-text")}><Icon size={18} aria-hidden /></span>
                  {!folded && <RowTitle>{label}</RowTitle>}
                </div>
              )
            })}
          </div>
        </nav>

        {!folded && (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (tree) comes from the `tree` spread of useNavTree, which the rule cannot see.
          <div aria-label={t("nav.listsLabel")} {...listsNav.tree} className="mt-4 flex flex-col gap-0.5 [&>[data-nav=section-chats]]:mt-4">
            {section("projects", t("nav.projects"), projectsOpen, projectsWaiting, <IconButton icon={Plus} size="xs" iconSize={16} label={t("nav.newProject")} excludeFromTabOrder className={ROW_TOOL} onPress={() => setDialog({ kind: "newProject" })} />)}
            {projectsOpen && (
              <>
                {loaded && projects.length === 0 && <p className={EMPTY}>{t("nav.emptyProjects")}</p>}
                {projectGroups.map(({ project: p, members, group, expanded }) => {
                  const id = `project-${p.id}`
                  const waiting = countOf(members, "waiting")
                  const running = countOf(members, "running")
                  const active = openProject === p.id || (!expanded && here === p.id) // folded over the open chat, it stands for it
                  return (
                    <div key={p.id} className="flex flex-col gap-0.5">
                      {/* biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see. */}
                      {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer. */}
                      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see. */}
                      <div
                        {...listsNav.row(id)}
                        {...reorder.dragProps("projects", p.id)}
                        aria-level={2}
                        aria-expanded={expanded}
                        aria-current={openProject === p.id ? "page" : undefined}
                        className={rowStyles({ kind: "project" })}
                        data-active={active || undefined}
                        data-lifted={reorder.dragging === p.id || undefined}
                        onClick={() => updatePrefs((x) => ({ expandedProjects: flip(x.expandedProjects, p.id) }))}
                        onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
                      >
                        {active && <ActiveMarker />}
                        <span className={GLYPH}><Chevron open={expanded} /></span>
                        <RowTitle>{p.name}</RowTitle>
                        <RowEnd
                          rest={waiting > 0 ? (
                              // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a count badge whose label is read as part of the row it sits in.
                              <span className={WAITING} aria-label={t("nav.waitingIn", { count: waiting })}>{waiting}</span>
                            ) : running > 0 ? (
                              <span className="size-3.5 flex-none animate-[zr-spin_0.9s_linear_infinite] rounded-full border-2 border-border-strong border-t-accent motion-reduce:animate-[zr-spin_3s_linear_infinite]" role="img" aria-label={t("nav.runningIn", { count: running })} />
                            ) : (
                              members.length
                            )}
                        >
                          <IconButton icon={Plus} size="xs" iconSize={16} label={t("nav.newChatIn", { name: p.name })} excludeFromTabOrder className={ROW_TOOL} onPress={() => navigate(paths.home(p.id))} />
                          <Menu
                            trigger={<IconButton icon={More} size="xs" iconSize={16} label={t("nav.moreFor", { name: p.name })} excludeFromTabOrder className={ROW_TOOL} data-more={id} />}
                            items={[
                              { id: "overview", label: t("project.overview") },
                              { id: "new", label: t("nav.newChatIn", { name: p.name }) },
                              { id: "delete", label: t("project.deleteAction"), danger: true }
                            ]}
                            onAction={(a) => (a === "overview" ? navigate(paths.project(p.id)) : a === "new" ? navigate(paths.home(p.id)) : setDialog({ kind: "deleteProject", project: p }))}
                          />
                        </RowEnd>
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
            {section(LOOSE, t("nav.channels"), looseOpen, countOf(loose, "waiting"), <IconButton icon={Plus} size="xs" iconSize={16} label={t("channel.new")} excludeFromTabOrder className={ROW_TOOL} onPress={() => setDialog({ kind: "channel", projectId: null })} />)}
            {looseOpen && (
              <>
                {loaded && loose.length === 0 && <p className={EMPTY}>{t("nav.noChannels")}</p>}
                {looseGroup.visible.map((c) => chatRow(c, 2, LOOSE))}
                {moreRow(LOOSE, looseGroup, 2)}
              </>
            )}
          </div>
        )}
        {/* The words of `Failed` (components/loaded.tsx) on one line: its scene is for a screen, and the open one draws it. */}
        {!folded && failed !== undefined && (
          <div role="alert" className="mt-2 flex items-center justify-between gap-2 pl-2.5 text-small text-fg-muted">
            <span className="min-w-0">{t("common.loadFailed")}</span>
            <Button variant="secondary" size="xs" className="flex-none" onPress={reload}>{t("common.retry")}</Button>
          </div>
        )}
      </div>

      <SidebarFoot
        folded={folded}
        place={<PlaceSwitcher places={LOCAL_PLACES} folded={folded} onNew={() => setDialog({ kind: "workspace" })} />}
        here={pathname}
        paused={pause.paused}
        onTogglePause={pause.toggle}
        pending={pending}
        onInbox={() => navigate(paths.inbox)}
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

