// Artefatos, the list: search in the header, type chips with Filtros, trash, Novo and upload, the list or grid of date groups,
// and a side panel that opens the artifact beside it (Expand takes it to its own route). The data is `useArtifacts`.
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog, ContextMenu, EmptyState, FilterChip, Menu, SearchField, Segmented, Banner, IconButton } from "@zorel/ui"
import { Filter, Plus } from "lucide-react"
import { useRef, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { ArtifactShell } from "../../artifacts/shell/artifact-shell"
import { downloadArtifact } from "../../artifacts/shell/bytes"
import { emptyAreaMenu, dropdownItems, listItemMenu, newMenu, trashItemMenu } from "../../artifacts/shell/menus"
import { m as shell } from "../../artifacts/shell/messages"
import { ShareDialog } from "../../artifacts/shell/share-dialog"
import { viewerName } from "../../artifacts/shell/use-source"
import { useWho } from "../../artifacts/shell/use-who"
import { Failed, Loading } from "../../components/loaded"
import { engine } from "../../engine"
import { read, write } from "../../platform/local-store"
import { TopBar } from "../../shell/top-bar"
import type { ArtifactMeta, EditableKind, MenuEntry } from "@zorel/client"
import { ArtifactList, type ViewMode } from "./artifact-list"
import { m } from "./messages"
import { CHIPS, OWNERS, chipCounts, filterArtifacts, type Chip, type OwnerFilter } from "./rules"
import { uploadArtifact } from "./upload"
import { useArtifacts, useDebounced } from "./use-artifacts"
import "./artifacts.css"

const VIEW_KEY = "zorel.artifacts.view"
const NEW_TITLE: Readonly<Record<EditableKind, "newDoc" | "newSheet" | "newBoard">> = { document: "newDoc", sheet: "newSheet", board: "newBoard" }
const OWNER_LABEL: Readonly<Record<OwnerFilter, "ownerAll" | "ownerPeople" | "ownerAgents">> = { all: "ownerAll", people: "ownerPeople", agents: "ownerAgents" }
type OpenMenu = { x: number; y: number; label: string; entries: MenuEntry[]; on: (id: string) => void }

export function ArtifactsHome() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const open = params.get("open")
  const [q, setQ] = useState("")
  const [chip, setChip] = useState<Chip | null>(null)
  const [owner, setOwner] = useState<OwnerFilter>("all")
  const [trashed, setTrashed] = useState(false)
  const [mode, setMode] = useState<ViewMode>(read(VIEW_KEY) === "list" ? "list" : "grid")
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [sharing, setSharing] = useState<ArtifactMeta | null>(null)
  const [deleting, setDeleting] = useState<ArtifactMeta | null>(null)
  const [problem, setProblem] = useState<string | undefined>()
  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const who = useWho()
  const { state, reload, hasMore, loadMore } = useArtifacts(useDebounced(q), trashed)
  const fail = (key: "uploadFailed" | "createFailed") => (e: Error) => setProblem(m(key, { reason: e.message }))
  const upload = (files: readonly File[]) => files.forEach((file) => void uploadArtifact(file).then((a) => setOpen(a.id), fail("uploadFailed")))
  const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files")
  const setOpen = (id: string | null) => setParams(id ? { open: id } : {}, { replace: true })

  const create = (kind: EditableKind) =>
    engine.artifacts.create({ kind, title: shell(NEW_TITLE[kind]) }).then((a) => navigate(a.id), fail("createFailed"))
  const newAction = (id: string) => (id === "upload" ? picker.current?.click() : void create(id.slice("new:".length) as EditableKind))
  const itemActions: Record<string, (a: ArtifactMeta) => void> = {
    open: (a) => setOpen(a.id),
    expand: (a) => navigate(a.id),
    share: setSharing,
    download: (a) => void downloadArtifact(a.id, viewerName(a), "application/octet-stream").catch(fail("uploadFailed")),
    trash: (a) => void engine.artifacts.trash(a.id).then(() => open === a.id && setOpen(null)),
    restore: (a) => void engine.artifacts.restore(a.id),
    delete: setDeleting
  }
  const showMenu = (next: OpenMenu) => setMenu(next)

  return (
    <>
      <TopBar title={t("nav.artifacts")}>
        <SearchField label={m("searchLabel")} value={q} onChange={setQ} size="sm" />
        <Segmented
          label={m("view")}
          value={mode}
          onChange={(id) => { setMode(id as ViewMode); write(VIEW_KEY, id) }}
          options={[{ id: "grid", label: m("viewGrid") }, { id: "list", label: m("viewList") }]}
        />
        <Menu trigger={<Button variant="primary" size="sm"><Plus size={14} aria-hidden />{m("new")}</Button>} items={dropdownItems(newMenu())} onAction={newAction} />
      </TopBar>
      <input ref={picker} type="file" multiple hidden aria-hidden tabIndex={-1} onChange={(event) => {
        const files = [...(event.target.files ?? [])]
        event.target.value = ""
        upload(files)
      }} />
      <div className="art-screen">
        <div
          className="art-main"
          data-dropping={dragging || undefined}
          onDragOver={(e) => { if (hasFiles(e.nativeEvent)) { e.preventDefault(); setDragging(true) } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
          onDrop={(e) => { if (hasFiles(e.nativeEvent)) { e.preventDefault(); setDragging(false); upload([...e.dataTransfer.files]) } }}
        >
          <div className="art-bar" role="group" aria-label={m("types")}>
            <FilterChip label={m("all")} selected={chip === null && !trashed} onPress={() => { setChip(null); setTrashed(false) }} />
            {CHIPS.map((each) => (
              <FilterChip key={each} label={shell(`kind.${each}` as "kind.document")} count={state.kind === "ready" ? chipCounts(state.data, owner)[each] : undefined} selected={chip === each} onPress={() => setChip(chip === each ? null : each)} />
            ))}
            <Menu
              trigger={<IconButton icon={Filter} label={m("filters")} />}
              items={OWNERS.map((id) => ({ id, label: m(OWNER_LABEL[id]), checked: owner === id }))}
              onAction={(id) => setOwner(id as OwnerFilter)}
            />
            <FilterChip label={m("trash")} selected={trashed} onPress={() => setTrashed(!trashed)} />
          </div>
          {problem && <Banner tone="warning" action={t("common.close")} onAction={() => setProblem(undefined)}>{problem}</Banner>}
          {state.kind === "loading" && <Loading />}
          {state.kind === "failed" && <Failed onRetry={reload} detail={state.message} />}
          {state.kind === "ready" && ready(state.data)}
          {dragging && <p className="art-drop-hint" aria-hidden>{m("dropHere")}</p>}
        </div>
        {open && (
          <aside className="art-panel" aria-label={shell("open")}>
            <ArtifactShell key={open} id={open} mode="panel" onExpand={() => navigate(open)} onClose={() => setOpen(null)} />
          </aside>
        )}
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} label={menu.label} entries={menu.entries} onAction={menu.on} onClose={() => setMenu(null)} />}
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

  function ready(data: readonly ArtifactMeta[]) {
    const shown = filterArtifacts(data, { chip, owner })
    if (shown.length === 0) {
      const searching = q.trim() !== "" || chip !== null || owner !== "all"
      const [title, hint] = searching ? [m("noResults"), m("noResultsHint")] : trashed ? [m("emptyTrash"), m("emptyTrashHint")] : [m("empty"), m("emptyHint")]
      return <EmptyState scene="artifacts" title={title} hint={hint} />
    }
    return (
      <>
      <ArtifactList
        items={shown}
        mode={mode}
        selectedId={open}
        whoOf={who.find}
        onOpen={(a) => (trashed ? undefined : setOpen(a.id))}
        onMenu={(a, x, y) => showMenu({ x, y, label: shell(trashed ? "menuTrash" : "menuItem"), entries: trashed ? trashItemMenu(a) : listItemMenu(a), on: (id) => itemActions[id]?.(a) })}
        onAreaMenu={(x, y) => !trashed && showMenu({ x, y, label: shell("menuEmpty"), entries: emptyAreaMenu(), on: newAction })}
      />
      {hasMore && <Button variant="ghost" size="sm" onPress={loadMore}>{m("loadMore")}</Button>}
      </>
    )
  }
}
