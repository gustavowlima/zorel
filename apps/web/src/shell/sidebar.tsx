// The sidebar (GPUI screens/sidebar.rs): the mark, the fold and search buttons, the places, then each project as a section of its
// own with its channels, and last Channels (the ones in no project), in the web's order: whose turn it is first (waiting for you, then working), then
// chats never placed by hand by latest activity, then the placed ones. Five chats per group until "Show more"; the open
// chat always shows. What is pinned comes first in its group and what is hidden waits behind "Show more" (order.ts `listed`);
// the places hidden (the last two from the start) wait in the panel of "More" (more-places.tsx). Folded (Mod+., or a narrow window) it is a rail of the places. Its folded state, open projects and
// closed sections are remembered (prefs.ts). Keyboard: the places and the lists are two trees, each one Tab stop.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, IconButton, Menu, Tooltip, cx } from "@zorel/ui"
import { ChevronDown, ChevronRight, ChevronUp, Folder, Hash, Lock, More, PanelLeft, Pin, Plus, Search } from "@zorel/icons"
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { engine } from "../engine"
import { BrandMark } from "./brand-mark"
import { AppUpdateCard } from "./app-update"
import { ChannelNewDialog } from "./channel-new"
import { agentName, chatDetail, chatTitle, statusLabel } from "./labels"
import { chatOf, homeProjectOf, paths, PLACES, placeOf } from "./navigation"
import { busyAgents, faceState, flip, lifted, listed, mergePlaces, ordered, setMember } from "./order"
import { defineMessages } from "../state/messages"
import { MorePlaces } from "./more-places"
import { LOCAL_PLACES, NewWorkspaceDialog, PlaceSwitcher } from "./places"
import { getPrefs, updatePrefs, usePrefs } from "./prefs"
import { ActiveMarker, RowDetail, RowEnd, RowText, RowTitle } from "./row-parts"
import { GLYPH, rowStyles } from "./row-styles"
import { ServerUpdateCard } from "./server-update"
import { type PauseState, PauseButton, SidebarFoot } from "./sidebar-foot"
import { DeleteChatDialog, DeleteProjectDialog, NewProjectDialog, RenameChatDialog } from "./shell-dialogs"
import { useShortcutLabel } from "./shortcuts"
import { useShell } from "./store"
import type { Agent, Chat, Project } from "./types"
import { type TreeItem, useNavTree } from "./use-nav-tree"
import { type Slot, useReorder } from "./use-reorder"
import { forgetChat } from "../screens/home/memory"

// A row's controls; their corner is concentric with the row's.
const ROW_TOOL = "flex-none rounded-inset text-fg-muted"
// A badge at the end of a row: how many chats wait for you in a collapsed group (the section) or in a project.
const WAITING = "flex-none rounded-full px-0 text-center text-label leading-small font-semibold text-warning"

// The sidebar: 268px, 56px folded; the width eases and the screen follows. On macOS (overlay title bar) the window controls sit above its first row (the top padding).
const SIDE = "group/side flex min-h-0 w-67 flex-none flex-col overflow-hidden bg-frame px-3 py-2 tracking-[-0.01em] text-fg-secondary transition-[width,padding] duration-(--dur) ease-out phone:w-full data-[folded]:w-14 data-[folded]:items-center data-[folded]:px-1.5 [:root[data-titlebar=overlay]_&]:pt-10 motion-reduce:transition-none"
// Its first row: the mark, search, pause and the fold button (folded, the mark over the button); on macOS the controls sit above it, in the top padding.
const HEAD = "flex h-(--control-h) shrink-0 items-center gap-1 pl-2.5 data-[folded]:h-auto data-[folded]:flex-col data-[folded]:p-0"
// The first place starts where the screen's panel does: 8px + the head + 8px is the top bar's height.
const SCROLL = "relative min-h-0 w-full flex-1 overflow-y-auto overscroll-contain pt-2 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
const EMPTY = "m-0 flex min-h-8 items-center px-2.5 text-small text-fg-muted"

// Folding the sidebar: the labels that come back fade in.
const FADE = "animate-[zr-fade_var(--dur)_ease-out]"

const VISIBLE = 5
const LOOSE = "chats"
/** The pinned rows of a group keep an order of their own: a row is dragged among its equals. */
const PINS = "pins:"

const m = defineMessages({
  en: { working: "{count} working", add: "New channel or project", moreProjectsOne: "Show 1 more project", moreProjects: "Show {count} more projects", more: "More", pin: "Pin", unpin: "Unpin", hide: "Hide", unhide: "Keep in sidebar", pinned: "Pinned" },
  "pt-BR": { working: "{count} trabalhando", add: "Novo canal ou projeto", moreProjectsOne: "Mostrar mais 1 projeto", moreProjects: "Mostrar mais {count} projetos", more: "Mais", pin: "Fixar", unpin: "Desafixar", hide: "Ocultar", unhide: "Mostrar na barra", pinned: "Fixado" }
})

type Dialog =
  | { kind: "rename"; chat: Chat }
  | { kind: "deleteChat"; chat: Chat }
  | { kind: "deleteProject"; project: Project }
  | { kind: "newProject" }
  | { kind: "channel"; projectId: string | null }
  | { kind: "workspace" }

/** The chevron after a section's name: points right, turns down when open. */
function Chevron({ open }: { open: boolean }) {
  return <ChevronDown size={14} aria-hidden className="flex-none -rotate-90 text-fg-muted transition-transform duration-150 data-[open]:rotate-0 motion-reduce:transition-none" data-open={open || undefined} />
}

const FACES = 3
/** The agents a channel, or a folded project, is busy with: small faces that overlap, their lines moving while they work. */
function Faces({ ids, agents, working, label }: { ids: readonly string[]; agents: readonly Agent[]; working: boolean; label?: string }) {
  const known = ids.flatMap((id) => { const at = agents.findIndex((a) => a.id === id); return at < 0 ? [] : [{ agent: agents[at]!, at }] })
  if (known.length === 0) return null
  return (
    <span className="inline-flex flex-none items-center [&>*:not(:first-child)]:-ml-1" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {known.slice(0, FACES).map(({ agent, at }) => <AgentFace key={agent.id} name={agent.name} color={agent.color} position={at} size={16} working={working} />)}
      {known.length > FACES && <span className="pl-1.5 text-label font-normal">+{known.length - FACES}</span>}
    </span>
  )
}

/** The place the dragged row will take: an outline that slides along the list, under the row. */
function DropSlot({ at }: { at: Slot | undefined }) {
  if (!at) return null
  return <i aria-hidden data-slot className="pointer-events-none absolute rounded-row border border-accent bg-accent-soft transition-[top] duration-200 ease-out motion-reduce:transition-none" style={at} />
}

export function Sidebar({ onPalette, onFold, folded: foldedProp, pause }: { onPalette: () => void; onFold: () => void; folded: boolean; pause: PauseState }) {
  const { loaded, failed, reload, chats, projects, agents, models, statuses, pending } = useShell()
  const prefs = usePrefs()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [dialog, setDialog] = useState<Dialog>()
  const [showAll, setShowAll] = useState<readonly string[]>([])
  const [moreOpen, setMoreOpen] = useState(false)
  const moreAt = useRef<HTMLDivElement>(null)
  const folded = foldedProp
  const openChat = chatOf(pathname)
  const openProject = homeProjectOf(pathname, search)
  const place = placeOf(pathname, search)

  const status = useMemo(() => lifted(chats, statuses), [chats, statuses])
  const top = useMemo(() => chats.filter((c) => !c.parentId), [chats])

  const commit = useCallback((group: string, ids: string[]) => {
    const failed = (e: unknown) => console.warn(`the order of ${group} was not saved`, e)
    if (group === "places") updatePrefs(() => ({ places: ids }))
    else if (group.startsWith(PINS)) updatePrefs((p) => ({ pinned: [...p.pinned.filter((id) => !ids.includes(id)), ...ids] }))
    else if (group === "projects") engine.workspaces.reorderProjects(ids).catch(failed)
    else engine.workspaces.reorderChats(group === LOOSE ? null : group, ids).catch(failed)
  }, [])
  const reorder = useReorder(commit)

  const placeOrder = mergePlaces(prefs.places, PLACES.map((p) => p.id))

  // A group's rows in the order shown, each with the drag group it belongs to, and how many stay behind "Show more".
  const groupOf = <T extends { id: string }>(key: string, natural: readonly T[], must: (item: T) => boolean, limit = VISIBLE) => {
    const all = showAll.includes(key)
    const isPinned = (id: string) => prefs.pinned.includes(id)
    const order = [...reorder.display(PINS + key, prefs.pinned.filter((id) => natural.some((x) => x.id === id))), ...reorder.display(key, natural.filter((x) => !isPinned(x.id)).map((x) => x.id))]
    const find = (ids: readonly string[]) => ids.flatMap((id) => natural.filter((x) => x.id === id))
    const { pinned, rest, more } = listed(order, { pinned: order.filter(isPinned), hidden: prefs.hidden, limit: all ? Infinity : limit, must: (id) => find([id]).some(must) })
    const ids = [...pinned, ...rest, ...(all ? more : [])]
    // Less can only be shown where more was: past the first few, or hidden by hand.
    const extra = natural.length > pinned.length + limit || natural.some((x) => prefs.hidden.includes(x.id))
    return { visible: find(ids), more: find(more), hidden: all ? 0 : more.length, all: all && extra, drag: (id: string) => (isPinned(id) ? PINS + key : key) }
  }
  const pin = (id: string) => updatePrefs((p) => ({ pinned: flip(p.pinned, id), hidden: setMember(p.hidden, id, false) }))
  const hide = (id: string) => updatePrefs((p) => ({ hidden: flip(p.hidden, id), pinned: setMember(p.pinned, id, false) }))
  /** What the menu of a chat and of a project says of this. A place keeps its order: it only goes into "More", or back. */
  const keeping = (id: string) => [
    { id: "pin", label: m(prefs.pinned.includes(id) ? "unpin" : "pin") },
    { id: "hide", label: m(prefs.hidden.includes(id) ? "unhide" : "hide") }
  ]
  const placesGroup = groupOf("places", placeOrder.flatMap((id) => PLACES.filter((p) => p.id === id)), (p) => p.id === place, PLACES.length)
  const countOf = (members: readonly Chat[], state: "waiting" | "running") => members.filter((c) => status.get(c.id)?.state === state).length

  const projectChats = (id: string) => top.filter((c) => c.projectId === id)
  const loose = top.filter((c) => c.projectId === null)
  const closed = (key: string) => prefs.collapsedSections.includes(key)
  const looseOpen = !closed(LOOSE)
  // Going to a project or to one of its chats opens it once; after that it folds like any other.
  const here = openProject ?? chats.find((c) => c.id === openChat)?.projectId
  // biome-ignore lint/correctness/useExhaustiveDependencies: openChat is the trigger: another chat of a folded project opens it again.
  useLayoutEffect(() => {
    if (here && !getPrefs().expandedProjects.includes(here)) updatePrefs((p) => ({ expandedProjects: setMember(p.expandedProjects, here, true) }))
  }, [here, openChat])

  // ----- the two trees' items, in visual order -----
  const moreLabel = (key: string, g: { hidden: number; all: boolean }) =>
    g.all ? t("nav.showLess") : key !== "projects" ? t("nav.showMore", { count: g.hidden }) : g.hidden === 1 ? m("moreProjectsOne") : m("moreProjects", { count: g.hidden })
  const moreItem = (key: string, g: { hidden: number; all: boolean }, parent?: string): TreeItem[] =>
    g.hidden > 0 || g.all ? [{ id: `more-${key}`, label: moreLabel(key, g), ...(parent && { parent }) }] : []
  // It stays while its panel is open, even when the last place hidden comes back.
  const morePlaces = placesGroup.more.length > 0 || moreOpen
  const placeItems: TreeItem[] = [
    ...(folded ? [{ id: "search-rail", label: t("nav.searchOrGo") }] : []),
    ...placesGroup.visible.map((p) => ({ id: p.id, label: t(p.label), group: placesGroup.drag(p.id) })),
    ...(morePlaces ? [{ id: "more-places", label: m("more") }] : [])
  ]
  const listItems: TreeItem[] = []
  const chatsOf = (key: string, members: readonly Chat[]) => groupOf(key, ordered(members, status), (c) => c.id === openChat || status.get(c.id)?.state === "waiting")
  const groupItems = (key: string, g: ReturnType<typeof chatsOf>, parent: string) => {
    for (const c of g.visible) listItems.push({ id: `chat-${c.id}`, label: chatTitle(c), parent, group: g.drag(c.id) })
    listItems.push(...moreItem(key, g, parent))
  }
  const projectsGroup = groupOf("projects", projects, (p) => p.id === here || countOf(projectChats(p.id), "waiting") > 0)
  const projectGroups = projectsGroup.visible.map((p) => {
    const members = projectChats(p.id)
    return { project: p, members, group: chatsOf(p.id, members), expanded: prefs.expandedProjects.includes(p.id) }
  })
  const looseGroup = chatsOf(LOOSE, loose)
  if (!folded) {
    for (const g of projectGroups) {
      listItems.push({ id: `project-${g.project.id}`, label: g.project.name, folder: { open: g.expanded }, group: projectsGroup.drag(g.project.id) })
      if (g.expanded) groupItems(g.project.id, g.group, `project-${g.project.id}`)
    }
    listItems.push(...moreItem("projects", projectsGroup))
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
    reorder.step(group, id.replace(/^(project|chat)-/, ""), down)
  }
  const placesNav = useNavTree({ items: placeItems, current: place, onReorder: (id, down) => onReorder(id, down, placeItems), onMenu: openMenu })
  const listsNav = useNavTree({
    items: listItems,
    current: here && !prefs.expandedProjects.includes(here) ? `project-${here}` : openChat ? `chat-${openChat}` : openProject ? `project-${openProject}` : undefined,
    onFold: fold,
    onReorder: (id, down) => onReorder(id, down, listItems),
    onMenu: openMenu
  })

  const keycap = useShortcutLabel()
  const searchLabel = `${t("nav.searchOrGo")} (${keycap("palette")})`
  const goChat = (c: Chat) => navigate(paths.chat(c.id))
  const closeDialog = () => setDialog(undefined)
  const goHomeAfterDelete = (match: boolean) => match && navigate(paths.home())

  // ----- rows -----
  // A lock only says something where other channels are shared; on a server of one's own every channel is private.
  const someShared = chats.some((c) => c.visibility === "shared")
  const chatRow = (c: Chat, group: string) => {
    const s = status.get(c.id)
    const label = s ? statusLabel(s, agents) : ""
    const at = Math.max(c.lastAt ?? c.createdAt, s?.updatedAt ?? 0)
    const state = faceState(s)
    const busy = busyAgents(s)
    const active = openChat === c.id
    const id = `chat-${c.id}`
    const Mark = someShared && c.visibility === "private" ? Lock : Hash
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
      // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
      <div
        key={id}
        {...listsNav.row(id)}
        {...reorder.dragProps(group, c.id)}
        aria-level={2}
        aria-current={active ? "page" : undefined}
        title={[label, chatDetail(c, agents, models), formatAge(at)].filter(Boolean).join(" · ")}
        className={cx(rowStyles({ kind: "chat" }), busy.length > 0 && "py-1.5")}
        data-active={active || undefined}
        data-emphasis={state === "waiting" || s?.unread || undefined}
        onClick={() => goChat(c)}
        onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
      >
        {active && <ActiveMarker />}
        <span className={cx(GLYPH, active ? "text-accent-text" : "text-fg-dim", busy.length > 0 && "self-start")}><Mark size={16} aria-hidden /></span>
        <RowText>
          <RowTitle className="flex-none">{chatTitle(c)}</RowTitle>
          {busy.length > 0 && (
            <span className="flex min-w-0 items-center gap-1.5">
              <Faces ids={busy} agents={agents} working={state !== "waiting"} />
              <RowDetail tone={state} className="text-label leading-label font-normal">{state === "working" && busy.length > 1 ? m("working", { count: busy.length }) : label}</RowDetail>
            </span>
          )}
        </RowText>
        {busy.length === 0 && (label || s?.unread) && <span className="sr-only">{label || t("notifications.unread")}</span>}
        <RowEnd rest={state === "waiting" ? <span className={WAITING} aria-hidden>1</span> : state === "failed" ? <i className="size-1.75 flex-none rounded-full bg-danger" aria-hidden /> : prefs.pinned.includes(c.id) && <Pin size={12} role="img" aria-label={m("pinned")} />}>
          <Menu
            trigger={<IconButton icon={More} size="xs" iconSize={16} label={t("nav.moreFor", { name: chatTitle(c) })} excludeFromTabOrder className={ROW_TOOL} data-more={id} />}
            items={[
              { id: "open", label: t("common.open") },
              ...keeping(c.id),
              { id: "rename", label: t("common.rename") },
              { id: "delete", label: t("common.delete"), danger: true }
            ]}
            onAction={(a) => (a === "open" ? goChat(c) : a === "pin" ? pin(c.id) : a === "hide" ? hide(c.id) : a === "rename" ? setDialog({ kind: "rename", chat: c }) : setDialog({ kind: "deleteChat", chat: c }))}
          />
        </RowEnd>
      </div>
    )
  }

  const moreRow = (key: string, g: { hidden: number; all: boolean }, level: number) =>
    (g.hidden > 0 || g.all) && (
      // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
      // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
      // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
      <div key={`more-${key}`} {...listsNav.row(`more-${key}`)} aria-level={level} className={rowStyles({ kind: "more" })} onClick={() => setShowAll((a) => flip(a, key))}>
        <span className={GLYPH}>{g.all ? <ChevronUp size={16} aria-hidden /> : <More size={16} aria-hidden />}</span>
        <RowTitle>{moreLabel(key, g)}</RowTitle>
      </div>
    )

  /** A section's name and its chevron. */
  const heading = (label: string, open: boolean) => (
    <span className="flex min-w-0 flex-1 items-center gap-1">
      <RowTitle className="flex-initial">{label}</RowTitle>
      <Chevron open={open} />
    </span>
  )
  /** Folded, a section answers for its channels: how many wait for you, else who works in them. */
  const inside = (members: readonly Chat[]) => {
    const waiting = countOf(members, "waiting")
    const running = countOf(members, "running")
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a count badge whose label is read as part of the row it sits in.
    return waiting > 0 ? <span className={WAITING} aria-label={t("nav.waitingIn", { count: waiting })}>{waiting}</span> : running > 0 ? <Faces ids={[...new Set(members.flatMap((c) => (status.get(c.id)?.state === "running" ? busyAgents(status.get(c.id)) : [])))]} agents={agents} working label={t("nav.runningIn", { count: running })} /> : null
  }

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
        <IconButton icon={PanelLeft} label={t(folded ? "nav.showSidebar" : "nav.hideSidebar", { key: keycap("sidebar") })} className="text-fg-secondary" onPress={onFold} />
      </div>

      <div className={SCROLL} data-reorder-scroll>
        <DropSlot at={reorder.slot} />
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
            {placesGroup.visible.map((p) => {
              const { id, icon: Icon } = p
              const label = t(p.label)
              return (
                // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
                // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
                // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
                <div
                  key={id}
                  {...placesNav.row(id)}
                  {...reorder.dragProps(placesGroup.drag(id), id)}
                  aria-level={1}
                  aria-current={place === id ? "page" : undefined}
                  aria-label={folded ? label : undefined}
                  title={folded ? label : undefined}
                  className={rowStyles({ kind: "place" })}
                  data-active={place === id || undefined}
                  onClick={() => navigate(p.path === "" ? paths.home() : `/${p.path}`)}
                  onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
                >
                  {place === id && <ActiveMarker />}
                  <span className={cx(GLYPH, place === id && "text-accent-text")}><Icon size={18} aria-hidden /></span>
                  {!folded && (
                    <>
                      <RowTitle>{label}</RowTitle>
                      <RowEnd rest={null}>
                        <Menu
                          trigger={<IconButton icon={More} size="xs" iconSize={16} label={t("nav.moreFor", { name: label })} excludeFromTabOrder className={ROW_TOOL} data-more={id} />}
                          items={[prefs.hidden.includes(id) ? { id: "pin", label: m("pin") } : { id: "hide", label: m("hide") }]}
                          onAction={() => hide(id)}
                        />
                      </RowEnd>
                    </>
                  )}
                </div>
              )
            })}
            {morePlaces && (
              <>
                {/* biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see. */}
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer. */}
                {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see. */}
                <div ref={moreAt} {...placesNav.row("more-places")} aria-level={1} aria-haspopup="dialog" aria-label={folded ? m("more") : undefined} title={folded ? m("more") : undefined} className={cx(rowStyles({ kind: "place" }), moreOpen && "bg-hover text-fg")} onClick={() => setMoreOpen(true)}>
                  <span className={GLYPH}><More size={18} aria-hidden /></span>
                  {!folded && (
                    <>
                      <RowTitle>{m("more")}</RowTitle>
                      <ChevronRight size={14} aria-hidden className="mr-2 flex-none text-fg-muted" />
                    </>
                  )}
                </div>
                <MorePlaces
                  anchor={moreAt}
                  open={moreOpen}
                  onOpenChange={setMoreOpen}
                  all={placeOrder.flatMap((id) => PLACES.filter((p) => p.id === id))}
                  more={placesGroup.more}
                  hidden={prefs.hidden}
                  onGo={(p) => navigate(p.path === "" ? paths.home() : `/${p.path}`)}
                  onToggle={hide}
                />
              </>
            )}
          </div>
        </nav>

        {!folded && (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (tree) comes from the `tree` spread of useNavTree, which the rule cannot see.
          <div aria-label={t("nav.listsLabel")} {...listsNav.tree} className="mt-4 flex flex-col gap-0.5">
            {projectGroups.map(({ project: p, members, group, expanded }) => {
              const id = `project-${p.id}`
              const active = openProject === p.id || (!expanded && here === p.id) // folded over the open chat, it stands for it
              return (
                // An open section ends in the space that parts it from the next; folded ones sit together, as a list.
                <div key={p.id} className={cx("flex flex-col gap-0.5", expanded && "pb-3.5")} data-reorder-block={projectsGroup.drag(p.id)}>
                  {/* biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see. */}
                  {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer. */}
                  {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see. */}
                  <div
                    {...listsNav.row(id)}
                    {...reorder.dragProps(projectsGroup.drag(p.id), p.id)}
                    aria-level={1}
                    aria-expanded={expanded}
                    aria-current={openProject === p.id ? "page" : undefined}
                    className={rowStyles({ kind: "section" })}
                    data-active={active || undefined}
                    onClick={() => fold(id, !expanded)}
                    onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
                  >
                    {active && <ActiveMarker />}
                    {heading(p.name, expanded)}
                    <RowEnd rest={(!expanded && inside(members)) || (prefs.pinned.includes(p.id) && <Pin size={12} role="img" aria-label={m("pinned")} />)}>
                      <Menu
                        trigger={<IconButton icon={More} size="xs" iconSize={16} label={t("nav.moreFor", { name: p.name })} excludeFromTabOrder className={ROW_TOOL} data-more={id} />}
                        items={[
                          { id: "overview", label: t("project.overview") },
                          { id: "new", label: t("nav.newChatIn", { name: p.name }) },
                          ...keeping(p.id),
                          { id: "delete", label: t("project.deleteAction"), danger: true }
                        ]}
                        onAction={(a) => (a === "overview" ? navigate(paths.project(p.id)) : a === "new" ? navigate(paths.home(p.id)) : a === "pin" ? pin(p.id) : a === "hide" ? hide(p.id) : setDialog({ kind: "deleteProject", project: p }))}
                      />
                      <IconButton icon={Plus} size="xs" iconSize={16} label={t("nav.newChatIn", { name: p.name })} excludeFromTabOrder className={ROW_TOOL} onPress={() => navigate(paths.home(p.id))} />
                    </RowEnd>
                  </div>
                  {expanded && (
                    <>
                      {loaded && members.length === 0 && <p className={EMPTY}>{t("nav.noChannels")}</p>}
                      {group.visible.map((c) => chatRow(c, group.drag(c.id)))}
                      {moreRow(p.id, group, 2)}
                    </>
                  )}
                </div>
              )
            })}
            {moreRow("projects", projectsGroup, 1)}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see. */}
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer. */}
            {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see. */}
            <div {...listsNav.row(`section-${LOOSE}`)} aria-level={1} aria-expanded={looseOpen} title={t("nav.chatsHint")} className={cx(rowStyles({ kind: "section" }), projectGroups.length > 0 && !projectGroups.at(-1)?.expanded && "mt-3.5")} onClick={() => fold(`section-${LOOSE}`, !looseOpen)} onContextMenu={(e) => (e.preventDefault(), openMenu(`section-${LOOSE}`))}>
              {heading(t("nav.channels"), looseOpen)}
              {!looseOpen && inside(loose)}
              <Menu
                trigger={<IconButton icon={Plus} size="xs" iconSize={16} label={m("add")} excludeFromTabOrder className={ROW_TOOL} data-more={`section-${LOOSE}`} />}
                items={[{ id: "channel", label: t("channel.new"), icon: Hash }, { id: "project", label: t("nav.newProject"), icon: Folder }]}
                onAction={(a) => setDialog(a === "project" ? { kind: "newProject" } : { kind: "channel", projectId: null })}
              />
            </div>
            {looseOpen && (
              <>
                {loaded && loose.length === 0 && <p className={EMPTY}>{t("nav.noChannels")}</p>}
                {looseGroup.visible.map((c) => chatRow(c, looseGroup.drag(c.id)))}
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

      <AppUpdateCard folded={folded} />
      <ServerUpdateCard folded={folded} />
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
      {dialog?.kind === "deleteChat" && <DeleteChatDialog chatId={dialog.chat.id} onClose={closeDialog} onDelete={() => { forgetChat(dialog.chat.id); goHomeAfterDelete(openChat === dialog.chat.id) }} />}
      {dialog?.kind === "deleteProject" && (
        <DeleteProjectDialog
          project={dialog.project}
          onClose={closeDialog}
          onDelete={() => {
            const id = dialog.project.id
            // Anywhere inside it (its home, its page, one of its chats): those go with it.
            goHomeAfterDelete(openProject === id || pathname === paths.project(id) || chats.some((c) => c.id === openChat && c.projectId === id))
          }}
        />
      )}
      {dialog?.kind === "newProject" && <NewProjectDialog onClose={closeDialog} onCreated={(id) => (closeDialog(), navigate(paths.project(id)))} />}
      {dialog?.kind === "channel" && <ChannelNewDialog projectId={dialog.projectId} onClose={closeDialog} onOpened={(id) => (closeDialog(), navigate(paths.chat(id)))} />}
      {dialog?.kind === "workspace" && <NewWorkspaceDialog places={LOCAL_PLACES} onClose={closeDialog} />}
    </aside>
  )
}

