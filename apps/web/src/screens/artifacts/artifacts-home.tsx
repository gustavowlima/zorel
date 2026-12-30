// Artefatos, the list: search, sort, view and Novo in the header; the last changed artifact leading, the folders, then every
// artifact with its kind filters, as a grid or a list by date. A card opens its artifact in its own route; "Abrir ao lado" (menu, or Cmd/Ctrl-click) opens the side panel instead, whose
// expand takes it to the route. The data is `useArtifacts`.
import { type ActionFeedback, ActionToast } from "../toast"
import { locale, t } from "@zorel/i18n"
import { Button, CenterSpinner, ConfirmDialog, ContextMenu, EmptyState, Menu, Presence, SearchField, SidePanel, Banner, IconButton, Page, cx, groupTitleStyles } from "@zorel/ui"
import { Grid2x2, List, Lock, More, Plus, Share, SortAsc } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { ArtifactShell } from "../../artifacts/shell/artifact-shell"
import { downloadArtifact, downloadSheet } from "../../artifacts/shell/bytes"
import { menuIcon } from "../../artifacts/shared/menu-icons"
import { emptyAreaMenu, folderMenu, listItemMenu, newMenu, trashItemMenu } from "../../artifacts/shell/menus"
import { m as shell } from "../../artifacts/shell/messages"
import { ShareDialog } from "../../artifacts/shell/share-dialog"
import { useWho } from "../../artifacts/shell/use-who"
import { Failed } from "../../components/loaded"
import { engine } from "../../engine"
import { read, write } from "../../platform/local-store"
import { Crumbs } from "../../shell/crumbs"
import { usePhone } from "../../shell/phone-nav"
import { useScreenSearch } from "../../shell/screen-search"
import { useShortcut } from "../../shell/shortcuts"
import { ACTIVE_TOOL, TopBar } from "../../shell/top-bar"
import type { ArtifactFolder, ArtifactMeta, EditableKind, MenuEntry } from "@zorel/client"
import { ArtifactList, type ArtifactContext, type ViewMode } from "./artifact-list"
import { LeadCard } from "./lead-card"
import { KIND_ICON } from "./kind-icons"
import { ActiveFilters } from "./active-filters"
import { useFolderDialogs } from "./folder-dialogs"
import { useFolderFacts } from "./folder-facts"
import { ARTIFACT_DRAG, childrenOf, isArtifactDrag, isFileDrag, pathOf, showsFolders } from "./folder-rules"
import { useFolders } from "./use-folders"
import { recall, remember } from "./list-memory"
import { usePlaces } from "./use-places"
import { m } from "./messages"
import { CHIPS, OWNERS, SORTS, activeFilters, entriesOf, filterEntries, sortEntries, type Chip, type FilterId, type OwnerFilter, type Sort } from "./rules"
import { uploadArtifact } from "./upload"
import { useArtifacts, useDebounced } from "./use-artifacts"

// A tool that is on (a sort or filter in effect, the trash view): the accent tint.

const VIEW_KEY = "zorel.artifacts.view"
// The kind each New row creates, for its icon colour (Upload is a plain file: neutral).
const NEW_KIND: Readonly<Record<string, string>> = { "new:document": "document", "new:sheet": "sheet", "new:board": "board", "new:table": "table" }
const NEW_TITLE: Readonly<Record<EditableKind, "newDoc" | "newSheet" | "newBoard" | "newTable">> = { document: "newDoc", sheet: "newSheet", board: "newBoard", table: "newTable" }
const CREATE_LABEL = { document: "createDocument", sheet: "createSheet", board: "createBoard" } as const
const OWNER_LABEL:Readonly<Record<OwnerFilter, "ownerAll" | "ownerPeople" | "ownerAgents">> = { all: "ownerAll", people: "ownerPeople", agents: "ownerAgents" }
const SORT_LABEL: Readonly<Record<Sort, "sortUpdated" | "sortCreated" | "sortTitle" | "sortTitleDesc">> = { updated: "sortUpdated", created: "sortCreated", title: "sortTitle", titleDesc: "sortTitleDesc" }
// The word of each type chip: a folder is "Pasta"; the artifact kinds are the shell's words.
const CHIP_LABEL: Readonly<Record<Chip, () => string>> = {
  folder: () => m("folderMeta"),
  document: () => shell("kind.document"),
  sheet: () => shell("kind.sheet"),
  board: () => shell("kind.board"),
  image: () => shell("kind.image"),
  pdf: () => shell("kind.pdf"),
  file: () => shell("kind.file")
}
// The kinds the list offers in sight (folders have their own section), in the plural.
const KIND_FILTERS = [["document", "kindsDocument"], ["sheet", "kindsSheet"], ["board", "kindsBoard"], ["image", "kindsImage"], ["pdf", "kindsPdf"], ["file", "kindsFile"]] as const
const KIND_BUTTON = "inline-flex h-7.5 cursor-default items-center gap-1.5 rounded-control-sm border-0 bg-transparent px-2.5 text-small [font-family:inherit] outline-none transition-colors duration-(--dur-fast) hover:bg-hover hover:text-fg active:bg-select touch:h-11 motion-reduce:transition-none"
const SECTION_TITLE = groupTitleStyles
type OpenMenu = { x: number; y: number; label: string; entries: MenuEntry[]; on: (id: string) => void }

export function ArtifactsHome() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const open = params.get("open")
  const folderParam = params.get("folder")
  const back = useRef(recall())
  const [q, setQ] = useState(back.current.q)
  const [chip, setChip] = useState<Chip | null>(back.current.chip)
  const [owner, setOwner] = useState<OwnerFilter>(back.current.owner)
  const [sort, setSort] = useState<Sort>(back.current.sort ?? "updated")
  const [trashed, setTrashed] = useState(back.current.trashed)
  const [owned, setOwned] = useState(back.current.owned ?? false)
  const main = useRef<HTMLDivElement>(null)
  // A wide window shows the search field; a phone opens it from an icon.
  const phone = usePhone()
  const search = useScreenSearch({ label: m("searchLabel"), value: q, onChange: setQ, enabled: phone && !open })
  const field = useRef<HTMLInputElement>(null)
  useShortcut("find", () => field.current?.focus(), { enabled: !phone && !open })
  const [mode, setMode] = useState<ViewMode>(read(VIEW_KEY) === "list" ? "list" : "grid")
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [sharing, setSharing] = useState<ArtifactMeta | null>(null)
  const [deleting, setDeleting] = useState<ArtifactMeta | null>(null)
  const [problem, setProblem] = useState<string | undefined>()
  const [dragging, setDragging] = useState(false)
  // Files on their way up, one in-progress card each (name only: the engine reports no progress).
  const [uploading, setUploading] = useState<readonly { key: number; name: string }[]>([])
  const uploadKey = useRef(0)
  const picker = useRef<HTMLInputElement>(null)
  const who = useWho()
  const placeOf = usePlaces()
  const folders = useFolders()
  const tree = folders.state.kind === "ready" ? folders.state.data : []
  const path = folderParam && folders.state.kind === "ready" ? pathOf(tree, folderParam) : undefined
  const current = path?.at(-1)
  const missing = folderParam !== null && folders.state.kind === "ready" && !current
  const browsing = showsFolders({ q, trashed, chip, owner, owned })
  // Browsing lists one place (the current folder, else the top level); a search, a filter or the trash spans every folder.
  const { state, reload, hasMore, loadMore } = useArtifacts(useDebounced(q), trashed, owned, browsing ? (current?.id ?? "root") : undefined)
  const fail = (key: "uploadFailed" | "createFailed") => (e: Error) => setProblem(m(key, { reason: e.message }))
  const { ask, dialog, moveArtifact } = useFolderDialogs(tree, setProblem)
  const upload = (files: readonly File[], folderId = current?.id) => files.forEach((file) => {
    const key = ++uploadKey.current
    const done = () => setUploading((all) => all.filter((u) => u.key !== key))
    setUploading((all) => [...all, { key, name: file.name }])
    void uploadArtifact(file, folderId ? { folder: folderId } : {}).then((a) => { done(); openFull(a.id) }, (e: Error) => { done(); fail("uploadFailed")(e) })
  })
  const hasFiles = (e: DragEvent) => isFileDrag([...(e.dataTransfer?.types ?? [])])
  // The panel and the folder both live in the address, so back and links work; changing one keeps the other.
  const setOpen = (id: string | null) => setParams((prev) => { const next = new URLSearchParams(prev); if (id) next.set("open", id); else next.delete("open"); return next }, { replace: true })
  const openFolder = (id: string | null) => setParams(id ? { folder: id } : {})

  // The way out of the list keeps what it showed; the way back (any of them) finds it again.
  const openFull = (id: string) => {
    remember({ q, chip, owner, sort, trashed, owned, scroll: main.current?.scrollTop ?? 0, focusId: id })
    navigate(id)
  }
  useEffect(() => remember({ q, chip, owner, sort, trashed, owned }), [q, chip, owner, sort, trashed, owned])
  const restored = useRef(false)
  useEffect(() => {
    if (restored.current || state.kind !== "ready") return
    restored.current = true
    const { scroll, focusId } = back.current
    if (main.current) main.current.scrollTop = scroll
    if (focusId) main.current?.querySelector<HTMLElement>(`[data-artifact="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true })
    remember({ focusId: null, scroll: 0 })
  }, [state.kind])

  const create = (kind: EditableKind) =>
    engine.artifacts.create({ kind, title: shell(NEW_TITLE[kind]), locale: locale(), ...(current && { folderId: current.id }) }).then((a) => openFull(a.id), fail("createFailed"))
  const newAction = (id: string) => (id === "new:folder" ? ask({ kind: "new", parentId: current?.id ?? null }) : id === "upload" ? picker.current?.click() : void create(id.slice("new:".length) as EditableKind))
  const itemActions: Record<string, (a: ArtifactMeta) => void> = {
    open: (a) => openFull(a.id),
    side: (a) => setOpen(a.id),
    share: setSharing,
    download: (a) => void (a.kind === "sheet" ? downloadSheet(a, "xlsx") : downloadArtifact(a)).catch(fail("uploadFailed")),
    trash: (a) => void engine.artifacts.trash(a.id).then(() => open === a.id && setOpen(null)),
    restore: (a) => void engine.artifacts.restore(a.id),
    delete: setDeleting,
    move: (a) => ask({ kind: "move-artifact", artifact: a })
  }
  const folderActions: Record<string, (f: ArtifactFolder) => void> = {
    open: (f) => openFolder(f.id),
    rename: (f) => ask({ kind: "rename", folder: f }),
    move: (f) => ask({ kind: "move-folder", folder: f }),
    share: (f) => ask({ kind: "share", folder: f }),
    delete: (f) => ask({ kind: "delete", folder: f })
  }
  // An artifact is being dragged (`moving`): it lands in a folder or, inside one, on a step of the breadcrumb. The move can be undone.
  const [moving, setMoving] = useState(false)
  const [overCrumb, setOverCrumb] = useState<string | null>()
  const [moved, setMoved] = useState<ActionFeedback>()
  const dropArtifact = (to: Pick<ArtifactFolder, "id" | "name"> | null, id: string) => {
    setMoving(false)
    setOverCrumb(undefined)
    const a = (state.kind === "ready" ? state.data : []).find((each) => each.id === id)
    if (!a || (a.folderId ?? null) === (to?.id ?? null)) return
    moveArtifact(a, to?.id ?? null, () => setMoved({ message: m("movedTo", { place: to?.name ?? t("nav.artifacts") }), action: { label: m("undo"), onPress: () => moveArtifact(a, a.folderId ?? null) } }))
  }
  const crumbDrop = (to: ArtifactFolder | null) => (to === null || to.access === "edit") && {
    dropProps: {
      "data-drop": overCrumb === (to?.id ?? null) ? "over" as const : moving ? "ready" as const : undefined,
      onDragOver: (e: React.DragEvent) => { if (isArtifactDrag(e.dataTransfer.types)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOverCrumb(to?.id ?? null) } },
      onDragLeave: () => setOverCrumb(undefined),
      onDrop: (e: React.DragEvent) => { e.preventDefault(); const id = e.dataTransfer.getData(ARTIFACT_DRAG); if (id) dropArtifact(to, id) }
    }
  }
  const showMenu = (next: OpenMenu) => setMenu(next)
  const filterLabel = (id: FilterId) => ({ q: () => `“${q.trim()}”`, chip: () => (chip ? CHIP_LABEL[chip]() : ""), owner: () => m(OWNER_LABEL[owner]), owned: () => m("ownedTables") })[id]()
  const clearFilter = (id: FilterId) => ({ q: () => setQ(""), chip: () => setChip(null), owner: () => setOwner("all"), owned: () => setOwned(false) })[id]()
  // The list's tools: sort and view in sight, filters and trash behind "⋯"; a phone has everything there.
  const filtering = chip !== null || owner !== "all" || owned
  const sorts = SORTS.map((id) => ({ id: `sort:${id}`, label: m(SORT_LABEL[id]), checked: sort === id }))
  const filters = [
    { id: "type:all", label: m("all"), checked: chip === null },
    ...CHIPS.map((each) => ({ id: `type:${each}`, label: CHIP_LABEL[each](), checked: chip === each })),
    { type: "separator" as const },
    ...OWNERS.map((id) => ({ id: `owner:${id}`, label: m(OWNER_LABEL[id]), checked: owner === id })),
    { type: "separator" as const },
    { id: "owned", label: m("ownedTables"), checked: owned }
  ]
  const views = [{ id: "view:grid", label: m("viewGrid"), checked: mode === "grid" }, { id: "view:list", label: m("viewList"), checked: mode === "list" }]
  const pick = (id: string) => {
    const [what, value = ""] = id.split(":")
    if (what === "sort") setSort(value as Sort)
    else if (what === "type") setChip(value === "all" ? null : (value as Chip))
    else if (what === "owner") setOwner(value as OwnerFilter)
    else if (what === "owned") setOwned(!owned)
    else if (what === "trash") setTrashed(!trashed)
    else { setMode(value as ViewMode); write(VIEW_KEY, value) }
  }
  // Folders list with the artifacts: the current place's children while browsing; a search, a filter or the Folder chip spans every
  // folder (by name); the trash and the document-tables filter have none.
  const needle = q.trim().toLocaleLowerCase()
  const kindsShown = !trashed && !missing
  const folderEntries = trashed || owned ? [] : browsing ? childrenOf(tree, current?.id ?? null) : tree.filter((f) => f.name.toLocaleLowerCase().includes(needle))
  const folderFacts = useFolderFacts({
    whoOf: who.find,
    moving,
    onOpen: (f) => openFolder(f.id),
    onDropArtifact: dropArtifact,
    onDropFiles: (f, files) => upload(files, f.id),
    onMenu: (f, x, y) => showMenu({ x, y, label: shell("menuFolder"), entries: folderMenu(f), on: (id) => folderActions[id]?.(f) })
  })

  // What letting go now would do; an artifact with no folder in sight and none above it has nowhere to land.
  const hint = dragging ? m("dropHere") : moving && (current || folderEntries.some((f) => f.access === "edit")) ? m("dropOnFolder") : ""
  return (
    <>
      <TopBar title={t("nav.artifacts")} {...(current && { back: { label: t("mobile.chat.back", { place: path?.at(-2)?.name ?? t("nav.artifacts") }), onPress: () => openFolder(current.parentId) } })} crumbs={path && <Crumbs>{crumbsOf(path)}</Crumbs>}>
        {search.button}
        {!phone && !open && <SearchField inputRef={field} className="w-65 min-w-0 shrink" label={m("searchLabel")} value={q} onChange={setQ} onKeyDown={(e) => e.key === "Escape" && setQ("")} />}
        {!phone && (
          <>
            <Menu
              trigger={<IconButton className={ACTIVE_TOOL} icon={SortAsc} label={`${m("sort")}: ${m(SORT_LABEL[sort])}`} data-active={sort !== "updated" || undefined} />}
              items={sorts}
              lead="check"
              onAction={pick}
            />
            <IconButton icon={mode === "grid" ? List : Grid2x2} label={m(mode === "grid" ? "viewList" : "viewGrid")} onPress={() => pick(mode === "grid" ? "view:list" : "view:grid")} />
          </>
        )}
        <Menu
          trigger={<IconButton className={ACTIVE_TOOL} icon={More} label={phone ? t("nav.moreFor", { name: t("nav.artifacts") }) : m("filtersAndTrash")} data-active={filtering || trashed || undefined} />}
          items={[...(phone ? [{ type: "section" as const, label: m("sort") }, ...sorts, { type: "section" as const, label: m("view") }, ...views] : []), { type: "section", label: m("filters") }, ...filters, { type: "separator" }, { id: "trash", label: m("trash"), checked: trashed }]}
          lead="check"
          onAction={pick}
        />
        {current?.canManage && <IconButton icon={Share} label={shell("share")} onPress={() => ask({ kind: "share", folder: current })} />}
        <Menu trigger={<Button variant="primary"><Plus size={16} aria-hidden />{m("new")}</Button>} lead="icon" iconOf={menuIcon} items={newMenu().map((entry) => (entry.type === "item" ? { ...entry, kindId: NEW_KIND[entry.id] } : entry))} onAction={newAction} />
      </TopBar>
      <input ref={picker} type="file" multiple hidden aria-hidden tabIndex={-1} onChange={(event) => {
        const files = [...(event.target.files ?? [])]
        event.target.value = ""
        upload(files)
      }} />
      {hint && <p aria-hidden className="pointer-events-none absolute bottom-6 left-1/2 z-10 m-0 -translate-x-1/2 rounded-control border border-border-floating bg-float px-3.5 py-2 text-small whitespace-nowrap text-fg-secondary shadow-float">{hint}</p>}
      {moved && <ActionToast feedback={moved} onClose={() => setMoved(undefined)} />}
      <div className="flex h-full min-h-0 min-w-0 flex-1">
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a file drop target and a context-menu area; it is not a control (the toolbar and cards inside are). */}
        <div
          ref={main}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-auto data-[dropping]:outline-1 data-[dropping]:-outline-offset-4 data-[dropping]:outline-dashed data-[dropping]:outline-accent"
          data-part="drop-area"
          data-dropping={dragging || undefined}
          onContextMenu={(e) => { if ((e.target === e.currentTarget || e.target === e.currentTarget.firstElementChild) && !trashed) { e.preventDefault(); showMenu({ x: e.clientX, y: e.clientY, label: shell("menuEmpty"), entries: emptyAreaMenu(), on: newAction }) } }}
          onDragStart={(e) => setMoving(isArtifactDrag(e.dataTransfer.types))}
          onDragEnd={() => setMoving(false)}
          onDragOver={(e) => { if (hasFiles(e.nativeEvent)) { e.preventDefault(); setDragging(true) } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
          onDrop={(e) => { if (hasFiles(e.nativeEvent)) { const onFolder = e.defaultPrevented; e.preventDefault(); setDragging(false); if (!onFolder) upload([...e.dataTransfer.files]) } }}
        >
          <Page className="min-h-full flex-none">
            {search.bar}
            <ActiveFilters ids={activeFilters({ q: "", chip: kindsShown && chip !== "folder" ? null : chip, owner, owned })} labelOf={filterLabel} onClear={clearFilter} />
            {uploading.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={m("uploadingLabel")}>
                {uploading.map((u) => (
                  <li key={u.key} className="flex h-14 items-center gap-3 rounded-card bg-surface px-4 text-small" aria-busy="true">
                    <span className="min-w-0 flex-1 truncate text-fg">{u.name}</span>
                    <span className="animate-pulse text-fg-muted">{m("uploading")}</span>
                  </li>
                ))}
              </ul>
            )}
            {problem && <Banner tone="warning" action={t("common.close")} onAction={() => setProblem(undefined)}>{problem}</Banner>}
            {missing && <EmptyState scene="artifacts" title={m("folderMissing")} hint={m("folderMissingHint")} action={<Button variant="secondary" size="sm" onPress={() => openFolder(null)}>{m("backToRoot")}</Button>} />}
            {!missing && folders.state.kind === "failed" && <Failed onRetry={folders.reload} detail={folders.state.message} />}
            {!missing && folders.state.kind !== "failed" && (state.kind === "loading" || (folderParam !== null && folders.state.kind === "loading")) && <CenterSpinner label={m("loading")} />}
            {!missing && folders.state.kind !== "failed" && state.kind === "failed" && <Failed onRetry={reload} detail={state.message} />}
            {!missing && folders.state.kind !== "failed" && state.kind === "ready" && (folderParam === null || folders.state.kind === "ready") && ready(state.data)}
          </Page>
          <p className="sr-only" role="status" aria-live="polite">{hint}</p>
        </div>
        <Presence show={open !== null}>{open && (
          <SidePanel className="min-w-90 basis-[min(--spacing(140),55%)]" aria-label={shell("open")}>
            <ArtifactShell key={open} id={open} mode="panel" onExpand={() => openFull(open)} onClose={() => setOpen(null)} />
          </SidePanel>
        )}</Presence>
      </div>
      {dialog}
      {menu && <ContextMenu at={menu} iconOf={menuIcon} label={menu.label} entries={menu.entries} onAction={menu.on} onClose={() => setMenu(null)} />}
      {sharing && <ShareDialog artifact={sharing} onClose={() => setSharing(null)} />}
      <ConfirmDialog
        isOpen={deleting !== null}
        title={m("deleteTitle", { title: deleting?.title ?? "" })}
        body={m("deleteBody")}
        action={shell("deleteForever")}
        cancel={t("common.cancel")}
        onCancel={() => setDeleting(null)}
        onConfirm={() => { const a = deleting; setDeleting(null); if (a) void engine.artifacts.remove(a.id) }}
      />
    </>
  )

  // Artefatos / A / B: every step before the last goes back to it, the last is the heading.
  // A folder seen only because of something inside it is marked, its name stays.
  function lockOf(f: ArtifactFolder) {
    return f.access === "none" && <Lock size={14} strokeWidth={1.6} className="mr-1 flex-none" role="img" aria-label={m("restrictedTip")} />
  }

  function crumbsOf(path: readonly ArtifactFolder[]) {
    return (
      <>
        <Crumbs.Link onPress={() => openFolder(null)} {...crumbDrop(null)}>{t("nav.artifacts")}</Crumbs.Link>
        {path.slice(0, -1).map((f) => <Crumbs.Link key={f.id} onPress={() => openFolder(f.id)} {...crumbDrop(f)}>{lockOf(f)}{f.name}</Crumbs.Link>)}
        <Crumbs.Current>{lockOf(path.at(-1)!)}{path.at(-1)!.name}</Crumbs.Current>
      </>
    )
  }

  function ready(data: readonly ArtifactMeta[]) {
    const shown = sortEntries(filterEntries(entriesOf(data, folderEntries), { chip, owner, owned }), sort)
    const searching = q.trim() !== "" || chip !== null || owner !== "all" || owned
    // On a phone the last change leads the top of the library; a folder, a search, a filter or the trash is just its list. A wider window shows files as a file window does.
    const lead = phone && browsing && !current && !trashed ? data.reduce<ArtifactMeta | undefined>((last, a) => (!last || a.updatedAt > last.updatedAt ? a : last), undefined) : undefined
    const folderItems = shown.filter((e) => e.type === "folder")
    const items = shown.filter((e) => e.type === "artifact" && e.artifact.id !== lead?.id)
    const context: ArtifactContext = {
      draggable: !trashed,
      selectedId: open,
      whoOf: who.find,
      placeOf,
      onOpen: (a, beside) => (trashed ? undefined : beside ? setOpen(a.id) : openFull(a.id)),
      onMenu: (a, x, y) => showMenu({ x, y, label: shell(trashed ? "menuTrash" : "menuItem"), entries: trashed ? trashItemMenu(a) : listItemMenu(a), on: (id) => itemActions[id]?.(a) })
    }
    const list = { ...context, folderFacts, mode, onAreaMenu: (x: number, y: number) => !trashed && showMenu({ x, y, label: shell("menuEmpty"), entries: emptyAreaMenu(), on: newAction }) }
    return (
      <>
        {!phone && kindsShown && kindFilters()}
        {lead && <LeadCard artifact={lead} {...context} />}
        {folderItems.length > 0 && (
          <section className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className={SECTION_TITLE}>{m("foldersLabel")}</h2>
              <Button variant="ghost" size="sm" onPress={() => ask({ kind: "new", parentId: current?.id ?? null })}>{m("newFolderTitle")}</Button>
            </div>
            <ArtifactList {...list} items={folderItems} grouped={false} label={m("foldersLabel")} />
          </section>
        )}
        {(items.length > 0 || chip !== null) && chip !== "folder" && (
          <section className="flex flex-col gap-4">
            <h2 className={cx(SECTION_TITLE, kindsShown && "not-phone:sr-only")}>{m(trashed ? "trash" : q.trim() ? "results" : current ? "inFolder" : "allArtifacts")}</h2>
            {phone && kindsShown && kindFilters()}
            {items.length > 0 ? <ArtifactList {...list} items={items} grouped={sort === "updated"} label={m("listLabel")} /> : nothing(searching)}
            {hasMore && <Button variant="ghost" size="sm" className="self-center" onPress={loadMore}>{m("loadMore")}</Button>}
          </section>
        )}
        {shown.length === 0 && (chip === null || chip === "folder") && nothing(searching)}
      </>
    )
  }

  function kindFilters() {
    return (
      <fieldset className="m-0 flex min-w-0 flex-wrap gap-1 border-0 p-0 not-phone:sticky not-phone:top-0 not-phone:z-2 not-phone:-mx-(--page-pad) not-phone:-mt-5 not-phone:-mb-3 not-phone:border-b not-phone:border-border not-phone:bg-canvas not-phone:px-3 not-phone:py-1.5" aria-label={m("kindsLabel")}>
        <button type="button" className={cx(KIND_BUTTON, chip === null ? "bg-control text-fg" : "text-fg-muted")} aria-pressed={chip === null} onClick={() => setChip(null)}>{m("all")}</button>
        {KIND_FILTERS.map(([id, label]) => {
          const Icon = KIND_ICON[id]
          return (
            <button key={id} type="button" data-kind={id} className={cx(KIND_BUTTON, chip === id ? "bg-control text-fg" : "text-fg-muted")} aria-pressed={chip === id} onClick={() => setChip(id)}>
              <Icon size={16} strokeWidth={1.6} className="text-(color:--kind)" aria-hidden />
              {m(label)}
            </button>
          )
        })}
      </fieldset>
    )
  }

  // Nothing to list: what to do about it, by why it is empty.
  function nothing(searching: boolean) {
    const [title, hint] = searching ? [m("noResults"), m("noResultsHint")] : trashed ? [m("emptyTrash"), m("emptyTrashHint")] : current ? [m("emptyFolder"), m("emptyFolderHint")] : [m("empty"), m("emptyHint")]
    // An empty library or folder offers every way to put something in it, next to the words that explain it.
    const starters = !searching && !trashed && (
      <div className="flex flex-wrap justify-center gap-2">
        {(["document", "sheet", "board"] as const).map((kind) => (
          <Button key={kind} variant="secondary" size="sm" onPress={() => void create(kind)}>{m(CREATE_LABEL[kind])}</Button>
        ))}
        <Button variant="secondary" size="sm" onPress={() => picker.current?.click()}>{m("upload")}</Button>
      </div>
    )
    return (
      <EmptyState
        scene="artifacts"
        className="my-auto"
        title={title}
        hint={hint}
        action={searching ? <Button variant="secondary" size="sm" onPress={() => { setQ(""); setChip(null); setOwner("all"); setOwned(false) }}>{m("clearFilters")}</Button> : starters}
      />
    )
  }
}
