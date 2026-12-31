// The column beside the rail (248px): Projects, each opening to its chats, and Channels (the chats in no project). In a list: whose
// turn it is first (waiting for you, then working), then chats never placed by hand by latest activity, then the placed ones. Five
// per group until "Show more"; the open chat always shows. What is pinned comes first in its group and what is hidden waits behind
// "Show more" (order.ts `listed`). Open projects and closed sections are remembered (prefs.ts). Keyboard: one tree, one Tab stop.
import { formatAge, t } from "@zorel/i18n"
import { AgentFace, Button, ColorPick, Dialog as Modal, IconButton, Menu, Skeleton, Tooltip, cx, hueColor } from "@zorel/ui"
import { ChevronDown, Folder, FolderOpen, Hash, Lock, More, Pin, Plus } from "@zorel/icons"
import { useCallback, useLayoutEffect, useMemo, useState } from "react"
import { useLocation, useNavigate } from "react-router"
import { engine } from "../engine"
import { ChannelNewDialog } from "./channel-new"
import { chatDetail, chatTitle, statusLabel } from "./labels"
import { chatOf, homeProjectOf, paths, projectOf } from "./navigation"
import { busyAgents, faceState, flip, lifted, listed, ordered, setMember } from "./order"
import { colorLabels } from "../components/color-labels"
import { defineMessages } from "../state/messages"
import { getPrefs, updatePrefs, usePrefs } from "./prefs"
import { ActiveMarker, DropSlot, RowDetail, RowEnd, RowText, RowTitle } from "./row-parts"
import { rowStyles } from "./row-styles"
import { DeleteChatDialog, DeleteProjectDialog, NewProjectDialog, RenameChatDialog } from "./shell-dialogs"
import { ownChats, useShell } from "./store"
import type { Agent, Chat, Project } from "./types"
import { UsageRow, useUsageRows } from "./usage-row"
import { type TreeItem, useNavTree } from "./use-nav-tree"
import { useReorder } from "./use-reorder"
import { forgetChat } from "../screens/home/memory"

// A row's controls; their corner is concentric with the row's.
const ROW_TOOL = "flex-none rounded-control-sm text-fg-muted"
// A badge at the end of a row: how many chats wait for you in a collapsed group (the section) or in a project.
const WAITING = "flex-none rounded-full px-0 text-center text-label leading-small font-semibold text-warning"

const LISTS = "relative min-h-0 w-full flex-1 overflow-y-auto overscroll-contain pb-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
/** What a row is: a folder for a project, # for a channel. */
const ROW_ICON = "flex-none text-fg-dim group-data-[active]/row:text-fg-muted"
const EMPTY = "m-0 flex min-h-8.5 items-center px-2.5 text-small text-fg-muted"

const VISIBLE = 5
const LOOSE = "chats"
const PROJECTS = "projects"
/** The pinned rows of a group keep an order of their own: a row is dragged among its equals. */
const PINS = "pins:"

const m = defineMessages({
  en: { working: "{count} working", moreProjectsOne: "Show 1 more project", moreProjects: "Show {count} more projects", pin: "Pin", unpin: "Unpin", hide: "Hide", unhide: "Keep in sidebar", pinned: "Pinned", folderColor: "Folder colour", colorOf: "Folder colour of {name}", noColor: "No colour", colorSaves: "Saved as you pick. Everyone in the project sees it.", colorFailed: "The colour was not saved. Try again.", foldIt: "Hide the chats of {name}", openIt: "Show the chats of {name}" },
  "pt-BR": { working: "{count} trabalhando", moreProjectsOne: "Mostrar mais 1 projeto", moreProjects: "Mostrar mais {count} projetos", pin: "Fixar", unpin: "Desafixar", hide: "Ocultar", unhide: "Mostrar na barra", pinned: "Fixado", folderColor: "Cor da pasta", colorOf: "Cor da pasta de {name}", noColor: "Sem cor", colorSaves: "A cor é salva na hora e aparece para todos do projeto.", colorFailed: "A cor não foi salva. Tente de novo.", foldIt: "Esconder as conversas de {name}", openIt: "Mostrar as conversas de {name}" }
})

type Dialog =
  | { kind: "rename"; chat: Chat }
  | { kind: "deleteChat"; chat: Chat }
  | { kind: "deleteProject"; project: Project }
  | { kind: "color"; projectId: string }
  | { kind: "newProject" }
  | { kind: "channel"; projectId: string | null }

/** The chevron after a name that folds: points right, turns down when open. It comes with the pointer. */
function Chevron({ open }: { open: boolean }) {
  return <ChevronDown size={14} aria-hidden className="flex-none -rotate-90 text-fg-muted opacity-0 transition-[rotate,opacity] duration-150 data-[open]:rotate-0 [@media(hover:none)]:opacity-100 group-hover/row:opacity-100 group-focus-visible/row:opacity-100 motion-reduce:transition-none" data-open={open || undefined} />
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

/** The colour of a project's folder, saved as it is picked: everyone in the project sees it. */
function FolderColorDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  const [color, setColor] = useState(project.color ?? null)
  const [failed, setFailed] = useState(false)
  const pick = (next: string | null) => {
    setColor(next)
    setFailed(false)
    engine.projects.update(project.id, { color: next }).catch((error: unknown) => {
      console.error("folder colour:", error)
      setColor(project.color ?? null)
      setFailed(true)
    })
  }
  return (
    <Modal title={m("colorOf", { name: project.name })} isOpen onClose={onClose} size="sm" closeLabel={t("common.close")}>
      <ColorPick value={color} onChange={pick} none={{ label: m("noColor"), onPick: () => pick(null) }} labels={colorLabels()} />
      {failed
        ? <p role="alert" className="m-0 text-small text-danger">{m("colorFailed")}</p>
        : <p className="m-0 text-small text-fg-muted">{m("colorSaves")}</p>}
    </Modal>
  )
}

export function Sidebar() {
  const { loaded, failed, reload, chats, desk, projects, agents, models, statuses } = useShell()
  const usage = useUsageRows()
  const prefs = usePrefs()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [dialog, setDialog] = useState<Dialog>()
  const [showAll, setShowAll] = useState<readonly string[]>([])
  const openChat = chatOf(pathname)
  const chatting = homeProjectOf(pathname, search)
  const openProject = chatting ?? projectOf(pathname)

  const status = useMemo(() => lifted(chats, statuses), [chats, statuses])
  const top = useMemo(() => ownChats(chats, desk), [chats, desk])

  const commit = useCallback((group: string, ids: string[]) => {
    const failed = (e: unknown) => console.warn(`the order of ${group} was not saved`, e)
    if (group.startsWith(PINS)) updatePrefs((p) => ({ pinned: [...p.pinned.filter((id) => !ids.includes(id)), ...ids] }))
    else if (group === PROJECTS) engine.workspaces.reorderProjects(ids).catch(failed)
    else engine.workspaces.reorderChats(group === LOOSE ? null : group, ids).catch(failed)
  }, [])
  const reorder = useReorder(commit)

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
  /** What the menu of a chat and of a project says of this. */
  const keeping = (id: string) => [
    { id: "pin", label: m(prefs.pinned.includes(id) ? "unpin" : "pin") },
    { id: "hide", label: m(prefs.hidden.includes(id) ? "unhide" : "hide") }
  ]
  const countOf = (members: readonly Chat[], state: "waiting" | "running") => members.filter((c) => status.get(c.id)?.state === state).length

  const projectChats = (id: string) => top.filter((c) => c.projectId === id)
  const loose = top.filter((c) => c.projectId === null)
  const closed = (key: string) => prefs.collapsedSections.includes(key)
  const looseOpen = !closed(LOOSE)
  const projectsOpen = !closed(PROJECTS)
  // Going to a project or to one of its chats opens it once; after that it folds like any other.
  const here = openProject ?? chats.find((c) => c.id === openChat)?.projectId
  // biome-ignore lint/correctness/useExhaustiveDependencies: openChat is the trigger: another chat of a folded project opens it again.
  useLayoutEffect(() => {
    if (here && !getPrefs().expandedProjects.includes(here)) updatePrefs((p) => ({ expandedProjects: setMember(p.expandedProjects, here, true) }))
  }, [here, openChat])

  // ----- the tree's items, in visual order -----
  const moreLabel = (key: string, g: { hidden: number; all: boolean }) =>
    g.all ? t("nav.showLess") : key !== PROJECTS ? t("nav.showMore", { count: g.hidden }) : g.hidden === 1 ? m("moreProjectsOne") : m("moreProjects", { count: g.hidden })
  const moreItem = (key: string, g: { hidden: number; all: boolean }, parent?: string): TreeItem[] =>
    g.hidden > 0 || g.all ? [{ id: `more-${key}`, label: moreLabel(key, g), ...(parent && { parent }) }] : []
  const listItems: TreeItem[] = []
  const chatsOf = (key: string, members: readonly Chat[]) => groupOf(key, ordered(members, status), (c) => c.id === openChat || status.get(c.id)?.state === "waiting")
  const groupItems = (key: string, g: ReturnType<typeof chatsOf>, parent: string) => {
    for (const c of g.visible) listItems.push({ id: `chat-${c.id}`, label: chatTitle(c), parent, group: g.drag(c.id) })
    listItems.push(...moreItem(key, g, parent))
  }
  const projectsGroup = groupOf(PROJECTS, projects, (p) => p.id === here || p.id === openProject || countOf(projectChats(p.id), "waiting") > 0)
  const projectGroups = projectsGroup.visible.map((p) => {
    const members = projectChats(p.id)
    return { project: p, members, group: chatsOf(p.id, members), expanded: prefs.expandedProjects.includes(p.id) }
  })
  const looseGroup = chatsOf(LOOSE, loose)
  listItems.push({ id: `section-${PROJECTS}`, label: t("nav.projects"), folder: { open: projectsOpen } })
  if (projectsOpen) {
    for (const g of projectGroups) {
      listItems.push({ id: `project-${g.project.id}`, label: g.project.name, folder: { open: g.expanded }, group: projectsGroup.drag(g.project.id) })
      if (g.expanded) groupItems(g.project.id, g.group, `project-${g.project.id}`)
    }
    listItems.push(...moreItem(PROJECTS, projectsGroup))
  }
  listItems.push({ id: `section-${LOOSE}`, label: t("nav.channels"), folder: { open: looseOpen } })
  if (looseOpen) groupItems(LOOSE, looseGroup, `section-${LOOSE}`)

  const fold = (id: string, open: boolean) => {
    if (id.startsWith("section-")) updatePrefs((p) => ({ collapsedSections: setMember(p.collapsedSections, id.slice(8), !open) }))
    else updatePrefs((p) => ({ expandedProjects: setMember(p.expandedProjects, id.slice(8), open) }))
  }
  const openMenu = (id: string) => document.querySelector<HTMLElement>(`[data-more="${CSS.escape(id)}"]`)?.click()
  const onReorder = (id: string, down: boolean) => {
    const group = listItems.find((i) => i.id === id)?.group
    if (!group) return
    reorder.step(group, id.replace(/^(project|chat)-/, ""), down)
  }
  const listsNav = useNavTree({
    items: listItems,
    current: here && !prefs.expandedProjects.includes(here) ? `project-${here}` : openChat ? `chat-${openChat}` : openProject ? `project-${openProject}` : undefined,
    onFold: fold,
    onReorder,
    onMenu: openMenu
  })

  const goChat = (c: Chat) => navigate(paths.chat(c.id))
  const closeDialog = () => setDialog(undefined)
  const coloring = dialog?.kind === "color" && projects.find((p) => p.id === dialog.projectId)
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
        data-inside={c.projectId !== null || undefined}
        data-active={active || undefined}
        data-emphasis={state === "waiting" || s?.unread || undefined}
        onClick={() => goChat(c)}
        onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
      >
        {active && <ActiveMarker of="lists" />}
        <Hash size={16} aria-hidden className={cx(ROW_ICON, busy.length > 0 && "mt-0.5 self-start")} />
        <RowText>
          <span className="flex min-w-0 items-center gap-1.5">
            <RowTitle className="flex-initial">{chatTitle(c)}</RowTitle>
            {someShared && c.visibility === "private" && <Lock size={12} aria-hidden className="flex-none text-fg-dim" />}
          </span>
          {busy.length > 0 && (
            <span className="flex min-w-0 items-center gap-1.5">
              <Faces ids={busy} agents={agents} working={state !== "waiting"} />
              <RowDetail tone={state} className="text-label leading-label font-normal">{state === "working" && busy.length > 1 ? m("working", { count: busy.length }) : label}</RowDetail>
            </span>
          )}
        </RowText>
        {busy.length === 0 && (label || s?.unread) && <span className="sr-only">{label || t("notifications.unread")}</span>}
        <RowEnd rest={state === "waiting" ? <i className="size-1.75 flex-none rounded-full bg-warning" aria-hidden /> : state === "failed" ? <i className="size-1.75 flex-none rounded-full bg-danger" aria-hidden /> : prefs.pinned.includes(c.id) && <Pin size={12} role="img" aria-label={m("pinned")} />}>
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
      <div key={`more-${key}`} {...listsNav.row(`more-${key}`)} aria-level={level} data-inside={(key !== PROJECTS && key !== LOOSE) || undefined} className={rowStyles({ kind: "more" })} onClick={() => setShowAll((a) => flip(a, key))}>
        <RowTitle>{moreLabel(key, g)}</RowTitle>
      </div>
    )

  /** A name and its chevron. */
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

  /** The title of a list: folds it, and what adds to it at the end. */
  const title = (key: string, label: string, open: boolean, members: readonly Chat[], add: string, onAdd: () => void, first = false) => (
    // biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see.
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer.
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see.
    <div {...listsNav.row(`section-${key}`)} aria-level={1} aria-expanded={open} {...(key === LOOSE && { title: t("nav.chatsHint") })} className={cx(rowStyles({ kind: "section" }), "mb-1", !first && "mt-6")} onClick={() => fold(`section-${key}`, !open)}>
      {heading(label, open)}
      {!open && inside(members)}
      <Tooltip text={add}>
        <IconButton icon={Plus} size="xs" iconSize={18} label={add} excludeFromTabOrder className={ROW_TOOL} onPress={onAdd} />
      </Tooltip>
    </div>
  )

  return (
    <div className="group/side flex h-full min-h-0 flex-col animate-[zr-fade_var(--dur)_ease-out]">
      <div className={LISTS} data-reorder-scroll>
        <DropSlot at={reorder.slot} />
        {/* Titles with nothing under them would read as "you have none": the lists come whole. */}
        {!loaded && failed === undefined ? <Skeleton rows={8} row="line" label={t("common.loading")} className="gap-4.5 px-2.5 pt-3" /> : (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (tree) comes from the `tree` spread of useNavTree, which the rule cannot see.
          <div aria-label={t("nav.listsLabel")} {...listsNav.tree} className="flex flex-col gap-0.5">
            {title(PROJECTS, t("nav.projects"), projectsOpen, top.filter((c) => c.projectId !== null), t("nav.newProject"), () => setDialog({ kind: "newProject" }), true)}
            {projectsOpen && (
              <>
              {projectGroups.map(({ project: p, members, group, expanded }) => {
                const id = `project-${p.id}`
                const ProjectIcon = expanded ? FolderOpen : Folder
                const active = openProject === p.id || (!expanded && here === p.id) // folded over the open chat, it stands for it
                return (
                  <div key={p.id} className="flex flex-col gap-0.5" data-reorder-block={projectsGroup.drag(p.id)}>
                    {/* biome-ignore lint/a11y/noStaticElementInteractions: the role (treeitem) and tab stop come from the `row()` spread of useNavTree, which the rule cannot see. */}
                    {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation (Enter, arrows) is handled on the tree container by useNavTree; the click is for the pointer. */}
                    {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: the role (treeitem) comes from the `row()` spread of useNavTree, which the rule cannot see. */}
                    <div
                      {...listsNav.row(id)}
                      {...reorder.dragProps(projectsGroup.drag(p.id), p.id)}
                      aria-level={1}
                      aria-expanded={expanded}
                      aria-current={openProject === p.id ? "page" : undefined}
                      className={rowStyles({ kind: "project" })}
                      data-active={active || undefined}
                      // Its page; its icon folds its chats.
                      onClick={() => navigate(paths.project(p.id))}
                      onContextMenu={(e) => (e.preventDefault(), openMenu(id))}
                    >
                      {active && <ActiveMarker of="lists" />}
                      {/* The tree folds it with ← and →: this is for the pointer. Under it the folder gives way to the chevron. */}
                      <button type="button" tabIndex={-1} aria-label={m(expanded ? "foldIt" : "openIt", { name: p.name })} className="group/fold -my-1 -ml-1 grid size-6 touch:size-11 flex-none cursor-default place-items-center rounded-control-sm border-0 bg-transparent p-0 text-inherit hover:bg-control-active"
                        onClick={(e) => (e.stopPropagation(), fold(id, !expanded))}>
                        <ProjectIcon size={16} aria-hidden className={cx(ROW_ICON, "col-start-1 row-start-1 [@media(hover:hover)]:group-hover/row:opacity-0")} style={p.color ? { color: hueColor(p.color) } : undefined} />
                        <ChevronDown size={16} aria-hidden data-open={expanded || undefined} className="col-start-1 row-start-1 -rotate-90 text-fg-secondary opacity-0 transition-[rotate] duration-150 data-[open]:rotate-0 [@media(hover:hover)]:group-hover/row:opacity-100 motion-reduce:transition-none" />
                      </button>
                      <RowTitle>{p.name}</RowTitle>
                      <RowEnd rest={(!expanded && inside(members)) || (prefs.pinned.includes(p.id) && <Pin size={12} role="img" aria-label={m("pinned")} />)}>
                        <Menu
                          trigger={<IconButton icon={More} size="xs" iconSize={16} label={t("nav.moreFor", { name: p.name })} excludeFromTabOrder className={ROW_TOOL} data-more={id} />}
                          items={[
                            { id: "overview", label: t("project.overview") },
                            { id: "new", label: t("nav.newChatIn", { name: p.name }) },
                            { id: "color", label: m("folderColor") },
                          ...keeping(p.id),
                            { id: "delete", label: t("project.deleteAction"), danger: true }
                          ]}
                          onAction={(a) => (a === "overview" ? navigate(paths.project(p.id)) : a === "new" ? navigate(paths.home(p.id)) : a === "color" ? setDialog({ kind: "color", projectId: p.id }) : a === "pin" ? pin(p.id) : a === "hide" ? hide(p.id) : setDialog({ kind: "deleteProject", project: p }))}
                        />
                        <IconButton icon={Plus} size="xs" iconSize={16} label={t("nav.newChatIn", { name: p.name })} excludeFromTabOrder className={ROW_TOOL} onPress={() => navigate(paths.home(p.id))} />
                      </RowEnd>
                    </div>
                    {expanded && (
                      <>
                        {loaded && members.length === 0 && <p className={cx(EMPTY, "pl-8.5")}>{t("nav.noChannels")}</p>}
                        {group.visible.map((c) => chatRow(c, group.drag(c.id)))}
                        {moreRow(p.id, group, 2)}
                      </>
                    )}
                  </div>
                )
              })}
              {moreRow(PROJECTS, projectsGroup, 1)}
              </>
            )}
            {title(LOOSE, t("nav.channels"), looseOpen, loose, t("channel.new"), () => setDialog({ kind: "channel", projectId: null }))}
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
        {failed !== undefined && (
          <div role="alert" className="mt-2 flex items-center justify-between gap-2 pl-2.5 text-small text-fg-muted">
            <span className="min-w-0">{t("common.loadFailed")}</span>
            <Button variant="secondary" size="xs" className="flex-none" onPress={reload}>{t("common.retry")}</Button>
          </div>
        )}
      </div>

      {/* How much is left of each AI. */}
      {usage.rows.length > 0 && <UsageRow {...usage} onOpen={() => navigate(paths.usage)} />}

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
      {coloring && <FolderColorDialog key={coloring.id} project={coloring} onClose={closeDialog} />}
      {dialog?.kind === "newProject" && <NewProjectDialog onClose={closeDialog} onCreated={(id) => (closeDialog(), navigate(paths.project(id)))} />}
      {dialog?.kind === "channel" && <ChannelNewDialog projectId={dialog.projectId} onClose={closeDialog} onOpened={(id) => (closeDialog(), navigate(paths.chat(id)))} />}
    </div>
  )
}

