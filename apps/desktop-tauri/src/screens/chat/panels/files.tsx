// The Files tab (apps/desktop/src/screens/chat/files.rs): the project's files as a tree, folders first, what the chat's
// turns changed marked (A/M/D, and on the folders holding it); a search keeps what matches. A file opens as a tab after
// the tree's own and is edited in place: unsaved marks the tab, Ctrl/⌘+S saves through the engine (asking first when the
// file changed on disk), closing an unsaved file asks. A row's right-click: open, open in app, show changes, reveal,
// make a file, rename, move to Zorel's trash (Undo under the tree), add to chat, copy path. Drag rows onto a folder to
// move them. The button at the end of the tabs takes the editor full window, where the sidebar also searches the files.
// ponytail: the editor is a plain text area (no syntax colours, folding or indent guides); a code editor widget is the
// upgrade when it is asked for.
import { engine } from "../../../engine"
import { t } from "@zorel/i18n"
import { Button, IconButton } from "@zorel/ui"
import { ChevronDown, ChevronRight, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, RefreshCw, Save, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"
import { useResource } from "../../../state/resource"
import { FindView, type FindMatch } from "./find"
import { VirtualRows } from "../../../components/virtual-rows"
import { between, defaultExpanded, followed, goneWith, lineRange, matching, movable, treeOf, visibleRows, type Row } from "./files-tree"
import { Choice, ContextMenu, TextPrompt, type ContextItem } from "./overlays"
import { Splitter } from "./splitter"
import type { ChangedTurn } from "./types"
import { baseName, Empty, FileIcon, parentOf, StatusMark } from "./ui"
import { Loading, Failed } from "../../../components/loaded"

type Doc = { state: "loading" } | { state: "cant" } | { state: "ready"; saved: string; text: string; saving: boolean }

const TREE_MIN = 200
const TREE_MAX = 480
/** A tree row's height before it is measured. */
const TREE_ROW_PX = 28
const TREE_DEFAULT = 280

interface FilesTabProps {
  chatId: string
  projectId: string | null
  /** The project's folder on this computer (the root of the chat's files), for a full path. */
  folder: string | null
  /** The engine runs on this computer: its default app and file manager mean something here. */
  local: boolean
  /** A turn or a git step changed the folder: the tree and the files nobody edited are read again. */
  version: number
  turns: readonly ChangedTurn[]
  onAddToChat: (text: string) => void
  onShowChanges: (turnId: string, path: string) => void
}

export function FilesTab({ chatId, projectId, folder, local, version, turns, onAddToChat, onShowChanges }: FilesTabProps) {
  const files = useResource(() => (projectId ? engine.panels.files(projectId, chatId) : Promise.resolve([])), ["projects"])
  const [expanded, setExpanded] = useState<ReadonlySet<string> | null>(null)
  const [open, setOpen] = useState<string[]>([])
  const [shown, setShown] = useState<string | null>(null)
  const [docs, setDocs] = useState<Record<string, Doc>>({})
  const [selected, setSelected] = useState<string[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<string | null>(null)
  const [query, setQuery] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [trashed, setTrashed] = useState<{ id: string; count: number } | null>(null)
  const [full, setFull] = useState(false)
  const [treeHidden, setTreeHidden] = useState(false)
  const [treeWidth, setTreeWidth] = useState(TREE_DEFAULT)
  const [side, setSide] = useState<"files" | "find">("files")
  const [findSignal, setFindSignal] = useState(0)
  const [menu, setMenu] = useState<{ x: number; y: number; items: ContextItem[] } | null>(null)
  const [dialog, setDialog] = useState<React.ReactNode>(null)
  const [reveal, setReveal] = useState<{ path: string; line: number; start: number; end: number } | null>(null)
  const dragged = useRef<string[]>([])
  const docsRef = useRef(docs)
  docsRef.current = docs

  const list = files.state.kind === "ready" ? files.state.data : undefined
  const tree = useMemo(() => treeOf(list ?? []), [list])
  const open0 = expanded ?? defaultExpanded(tree)
  const searching = query.trim() !== ""
  const shownTree = searching ? matching(tree, query.trim()) : tree
  const rows = useMemo(() => visibleRows(shownTree, open0, searching), [shownTree, open0, searching])
  const dirty = (path: string) => {
    const doc = docs[path]
    return doc?.state === "ready" && doc.text !== doc.saved
  }
  const changed = (path: string) => list?.some((f) => f.path === path && f.status !== null) ?? false

  // ---------- documents ----------
  const readDoc = (path: string) => {
    setDocs((all) => ({ ...all, [path]: { state: "loading" } }))
    engine.panels.readFile(chatId, path).then(
      (file) => setDocs((all) => ({ ...all, [path]: file.contents === null ? { state: "cant" } : { state: "ready", saved: file.contents, text: file.contents, saving: false } })),
      (e) => {
        console.warn("read", path, e)
        setDocs((all) => ({ ...all, [path]: { state: "cant" } }))
      }
    )
  }
  const openFile = (path: string) => {
    setOpen((o) => (o.includes(path) ? o : [...o, path]))
    setShown(path)
    if (!docsRef.current[path]) readDoc(path)
  }
  // After a turn or an undo changed the folder: the open files nobody edited are read again.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    files.reload()
    for (const path of open) {
      const doc = docsRef.current[path]
      if (!doc || doc.state === "cant" || (doc.state === "ready" && doc.text === doc.saved)) readDoc(path)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new version reads again
  }, [version])

  const closeFile = (path: string) => {
    setDocs(({ [path]: _gone, ...rest }) => rest)
    const at = open.indexOf(path)
    const rest = open.filter((p) => p !== path)
    setOpen(rest)
    if (shown === path) setShown(rest[Math.min(at, rest.length - 1)] ?? null)
  }
  const askClose = (path: string) => {
    if (!dirty(path)) return closeFile(path)
    setDialog(
      <Choice
        title={t("explorer.unsavedTitle", { name: baseName(path) })}
        body={t("explorer.unsavedBody")}
        onClose={() => setDialog(null)}
        answers={[
          { label: t("explorer.save"), variant: "primary", run: () => void save(path, true) },
          { label: t("explorer.dontSave"), run: () => closeFile(path) },
          { label: t("common.cancel"), variant: "ghost" }
        ]}
      />
    )
  }
  const write = async (path: string, text: string, thenClose: boolean) => {
    setDocs((all) => (all[path]?.state === "ready" ? { ...all, [path]: { ...(all[path] as Extract<Doc, { state: "ready" }>), saving: true } } : all))
    try {
      await engine.panels.writeFile(chatId, path, text)
      setError(null)
      if (thenClose) return closeFile(path)
      setDocs((all) => {
        const doc = all[path]
        return doc?.state === "ready" ? { ...all, [path]: { ...doc, saved: text, saving: false } } : all
      })
    } catch (e) {
      console.warn("save", path, e)
      setError(t("explorer.saveFailed"))
      setDocs((all) => {
        const doc = all[path]
        return doc?.state === "ready" ? { ...all, [path]: { ...doc, saving: false } } : all
      })
    }
  }
  // Before the write the file as it is on disk is read: changed since it was read or saved, the person decides.
  const save = async (path: string, thenClose = false) => {
    const doc = docsRef.current[path]
    if (doc?.state !== "ready" || doc.saving) return
    const { text, saved } = doc
    setDocs((all) => ({ ...all, [path]: { ...doc, saving: true } }))
    let onDisk: string | null = null
    try {
      onDisk = (await engine.panels.readFile(chatId, path)).contents
    } catch {
      onDisk = null // a file that can't be read here (binary, over 1 MB, gone) can't be compared: it is written
    }
    if (onDisk !== null && onDisk !== saved) {
      setDocs((all) => ({ ...all, [path]: { ...doc, saving: false } }))
      setDialog(
        <Choice
          title={t("explorer.changedTitle", { name: baseName(path) })}
          body={t("explorer.changedBody")}
          onClose={() => setDialog(null)}
          answers={[
            { label: t("explorer.overwrite"), variant: "danger", run: () => void write(path, text, thenClose) },
            { label: t("explorer.loadDisk"), run: () => readDoc(path) },
            { label: t("common.cancel"), variant: "ghost" }
          ]}
        />
      )
      return
    }
    await write(path, text, thenClose)
  }

  // ---------- operations on the folder ----------
  const fs = async (op: Parameters<typeof engine.panels.fs>[1]) => {
    try {
      const answer = await engine.panels.fs(chatId, op)
      setError(null)
      if (op.op === "delete") {
        setTrashed(answer.trashId ? { id: answer.trashId, count: op.paths.length } : null)
        open.filter((p) => goneWith(p, op.paths)).forEach(closeFile)
      } else if (op.op === "create" || op.op === "rename" || op.op === "restore") {
        setTrashed(null) // a change of its own ends the bar that offers to undo the last delete
      }
      const renames: Array<[string, string]> =
        op.op === "rename" ? [[op.path, op.to]] : op.op === "move" ? op.paths.map((from) => [from, op.to === "" ? baseName(from) : `${op.to}/${baseName(from)}`]) : []
      if (renames.length > 0) follow(renames)
      if (["create", "rename", "delete", "restore", "move"].includes(op.op)) {
        setSelected([])
        setAnchor(null)
        files.reload()
      }
    } catch (e) {
      console.warn("fs", op.op, e)
      setError(t("explorer.failed"))
    }
  }
  // A renamed or moved path: its open tab, the tab shown and its document follow it.
  const follow = (renames: Array<[string, string]>) => {
    const to = (path: string) => renames.reduce((p, [from, dest]) => followed(p, from, dest), path)
    setOpen((o) => o.map(to))
    setShown((s) => (s === null ? s : to(s)))
    setDocs((all) => Object.fromEntries(Object.entries(all).map(([p, doc]) => [to(p), doc])))
  }
  const trash = (paths: string[]) => paths.length > 0 && void fs({ op: "delete", paths })
  const moveInto = (target: string, paths: string[]) => {
    const moving = movable(target, paths)
    if (moving.length > 0) void fs({ op: "move", paths: moving, to: target })
  }
  const fullPath = (path: string) => (folder ? `${folder}/${path}` : path)
  const copy = (text: string) => navigator.clipboard?.writeText(text).catch((e: unknown) => console.warn("copy", e))

  const newFileIn = (dir: string) =>
    setDialog(
      <TextPrompt
        title={t("explorer.newFile")}
        description={t("explorer.newFileHint")}
        placeholder={t("explorer.newFileHint")}
        label={t("explorer.newFile")}
        confirm={t("explorer.create")}
        accept={(v) => v.replace(/^\/+|\/+$/g, "") !== ""}
        onSubmit={(v) => {
          const typed = v.replace(/^\/+|\/+$/g, "")
          void fs({ op: "create", path: dir === "" ? typed : `${dir}/${typed}` })
        }}
        onClose={() => setDialog(null)}
      />
    )
  const renameIn = (path: string) =>
    setDialog(
      <TextPrompt
        title={t("explorer.rename")}
        initial={baseName(path)}
        label={t("explorer.rename")}
        confirm={t("explorer.rename")}
        accept={(v) => v !== "" && !v.includes("/")}
        onSubmit={(v) => void fs({ op: "rename", path, to: parentOf(path) === "" ? v : `${parentOf(path)}/${v}` })}
        onClose={() => setDialog(null)}
      />
    )
  const showChanges = (path: string) => {
    const turn = [...turns].sort((a, b) => b.at - a.at).find((each) => each.changes.some((c) => c.path === path))
    if (turn) onShowChanges(turn.turnId, path)
  }
  const openMatch = (match: FindMatch) => {
    openFile(match.path)
    setReveal({ path: match.path, line: match.line, start: match.start, end: match.end })
  }
  const startFind = () => {
    setFull(true)
    setTreeHidden(false)
    setSide("find")
    setFindSignal((n) => n + 1)
  }

  // ---------- the tree ----------
  const toggleFolder = (path: string, on?: boolean) =>
    setExpanded((current) => {
      const next = new Set(current ?? defaultExpanded(tree))
      if (on ?? !next.has(path)) next.add(path)
      else next.delete(path)
      return next
    })
  const clickRow = (row: Row, event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey) {
      setSelected((s) => (s.includes(row.path) ? s.filter((p) => p !== row.path) : [...s, row.path]))
      setAnchor(row.path)
      setCursor(row.path)
    } else if (event.shiftKey) {
      setSelected(between(rows, anchor ?? cursor ?? row.path, row.path))
      setCursor(row.path)
    } else {
      setSelected([row.path])
      setAnchor(row.path)
      setCursor(row.path)
      if (row.folder) toggleFolder(row.path)
      else openFile(row.path)
    }
  }
  const stepCursor = (delta: number, extend: boolean) => {
    if (rows.length === 0) return
    const at = rows.findIndex((r) => r.path === cursor)
    const next = at < 0 ? 0 : Math.min(Math.max(at + delta, 0), rows.length - 1)
    const path = rows[next]?.path
    if (path === undefined) return
    if (extend) {
      const from = anchor ?? cursor ?? path
      setAnchor(from)
      setSelected(between(rows, from, path))
    } else {
      setSelected([path])
      setAnchor(path)
    }
    setCursor(path)
  }
  const treeKey = (event: React.KeyboardEvent) => {
    const focused = cursor ?? selected[0]
    const row = rows.find((r) => r.path === focused)
    const mac = /Mac/i.test(navigator.platform)
    if (event.key === "F2" || (mac && event.key === "Enter" && !event.shiftKey)) {
      if (focused && selected.length <= 1) renameIn(focused)
    } else if (event.key === "ArrowDown") stepCursor(1, event.shiftKey)
    else if (event.key === "ArrowUp") stepCursor(-1, event.shiftKey)
    else if (event.key === "Home") stepCursor(-rows.length, event.shiftKey)
    else if (event.key === "End") stepCursor(rows.length, event.shiftKey)
    else if (event.key === "Enter" && row) {
      setSelected([row.path])
      if (row.folder) toggleFolder(row.path)
      else openFile(row.path)
    } else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && row?.folder) toggleFolder(row.path, event.key === "ArrowRight")
    else if (event.key === "Delete" || event.key === "Backspace") trash(selected.length > 0 ? selected : focused ? [focused] : [])
    else if (event.key === "Escape") setSelected([])
    else return
    event.preventDefault()
  }
  const rowMenu = (row: Row, event: React.MouseEvent) => {
    event.preventDefault()
    const multi = selected.length > 1 && selected.includes(row.path)
    const paths = multi ? selected : [row.path]
    const items: ContextItem[] = multi
      ? [
          { id: "add", label: t("workspace.addToChat"), run: () => onAddToChat(selected.map((p) => `\`${p}\``).join("\n")) },
          { id: "copy", label: t("explorer.copyPaths"), run: () => copy(selected.map(fullPath).join("\n")) },
          { id: "delete", label: t("explorer.delete"), danger: true, separator: true, run: () => trash(selected) }
        ]
      : [
          ...(row.folder ? [] : [{ id: "open", label: t("explorer.open"), run: () => openFile(row.path) }]),
          ...(local ? [{ id: "app", label: t("explorer.openInApp"), run: () => void fs({ op: "open", path: row.path }) }] : []),
          ...(!row.folder && changed(row.path) ? [{ id: "changes", label: t("explorer.showChanges"), run: () => showChanges(row.path) }] : []),
          ...(local ? [{ id: "reveal", label: t("explorer.reveal"), run: () => void fs({ op: "reveal", path: row.path }) }] : []),
          { id: "new", label: t("explorer.newFileHere"), separator: true, run: () => newFileIn(row.folder ? row.path : parentOf(row.path)) },
          { id: "rename", label: t("explorer.rename"), run: () => renameIn(row.path) },
          { id: "delete", label: t("explorer.delete"), danger: true, run: () => trash(paths) },
          { id: "add", label: t("workspace.addToChat"), separator: true, run: () => onAddToChat(`\`${row.path}\``) },
          { id: "copy", label: t("explorer.copyPath"), run: () => copy(fullPath(row.path)) },
          { id: "rel", label: t("explorer.copyRelative"), run: () => copy(row.path) }
        ]
    setMenu({ x: event.clientX, y: event.clientY, items })
  }

  const treeView = (
    <div className="pn-tree-wrap">
      <div className="pn-tree-bar">
        <input className="zr-input" type="search" aria-label={t("explorer.search")} placeholder={t("explorer.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
        <IconButton icon={RefreshCw} label={t("common.reload")} onPress={files.reload} />
      </div>
      {error && (
        <p role="alert" className="pn-error pn-pad">
          {error}
        </p>
      )}
      {trashed && (
        <div className="pn-bar" role="status">
          <span className="pn-grow">{t("explorer.deleted", { count: trashed.count })}</span>
          <Button size="sm" variant="ghost" onPress={() => void fs({ op: "restore", id: trashed.id })}>
            {t("explorer.undo")}
          </Button>
        </div>
      )}
      {files.state.kind === "loading" && <Loading />}
      {files.state.kind === "failed" && <Failed detail={t("common.loadFailedHint")} onRetry={files.reload} />}
      {files.state.kind === "ready" && rows.length === 0 && <p className="pn-muted pn-pad">{searching ? t("explorer.noMatch") : t("workspace.noFolderHint")}</p>}
      {files.state.kind === "ready" && rows.length > 0 && (
        <VirtualRows
          own
          items={rows}
          getKey={(row) => row.path}
          estimate={TREE_ROW_PX}
          rowRole="none"
          reveal={cursor === null ? undefined : rows.findIndex((r) => r.path === cursor)}
          label={t("explorer.label")}
          className="pn-tree"
          hostProps={{
            role: "tree",
            "aria-multiselectable": true,
            tabIndex: 0,
            onKeyDown: treeKey,
            onDragOver: (e) => dragged.current.length > 0 && e.preventDefault(),
            onDrop: (e) => {
              e.preventDefault()
              moveInto("", dragged.current)
            }
          }}
          render={(row) => {
            const isOpen = row.folder && (searching || open0.has(row.path))
            const pick = selected.includes(row.path)
            return (
              <div
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.folder ? isOpen : undefined}
                aria-selected={pick}
                data-cursor={cursor === row.path || undefined}
                draggable
                className="pn-tree-row"
                style={{ paddingLeft: 8 + row.depth * 14 }}
                onClick={(e) => clickRow(row, e)}
                onContextMenu={(e) => rowMenu(row, e)}
                onDragStart={(e) => {
                  dragged.current = pick ? selected : [row.path]
                  e.dataTransfer.setData("text/plain", dragged.current.join("\n"))
                  e.dataTransfer.effectAllowed = "move"
                }}
                onDragEnd={() => (dragged.current = [])}
                onDragOver={(e) => row.folder && dragged.current.length > 0 && (e.preventDefault(), e.stopPropagation())}
                onDrop={(e) => {
                  if (!row.folder) return
                  e.preventDefault()
                  e.stopPropagation()
                  moveInto(row.path, dragged.current)
                }}
              >
                {row.folder ? isOpen ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden /> : <span className="pn-chevron-space" />}
                <FileIcon path={row.path} folder={row.folder} />
                <span className="pn-grow pn-truncate">{row.node.name}</span>
                {row.node.status && <StatusMark status={row.node.status} />}
              </div>
            )
          }}
        />
      )}
    </div>
  )

  // ---------- tabs and the shown file ----------
  const sidebar = full ? (
    <div className="pn-sidebar" style={{ width: treeWidth }}>
      <div className="pn-segmented" role="tablist" aria-label={t("explorer.label")}>
        <button role="tab" aria-selected={side === "files"} onClick={() => setSide("files")}>
          {t("workspace.files")}
        </button>
        <button role="tab" aria-selected={side === "find"} onClick={() => (setSide("find"), setFindSignal((n) => n + 1))}>
          {t("explorer.find")}
        </button>
      </div>
      {side === "files" ? treeView : <FindView chatId={chatId} focusSignal={findSignal} onOpen={openMatch} />}
      <Splitter label={t("explorer.resizeTree")} edge="right" value={treeWidth} min={TREE_MIN} max={TREE_MAX} onChange={setTreeWidth} />
    </div>
  ) : null

  const doc = shown ? docs[shown] : undefined
  const body = shown ? (
    <FileView
      path={shown}
      doc={doc}
      saving={doc?.state === "ready" && doc.saving}
      dirty={dirty(shown)}
      local={local}
      changed={changed(shown)}
      reveal={reveal?.path === shown ? reveal : null}
      onRevealed={() => setReveal(null)}
      onText={(text) => setDocs((all) => (all[shown]?.state === "ready" ? { ...all, [shown]: { ...(all[shown] as Extract<Doc, { state: "ready" }>), text } } : all))}
      onSave={() => void save(shown)}
      onOpenInApp={() => void fs({ op: "open", path: shown })}
      onShowChanges={() => showChanges(shown)}
    />
  ) : full ? (
    <p className="pn-muted pn-pad">{t("explorer.noFile")}</p>
  ) : (
    treeView
  )

  return (
    <div className={`pn-files${full ? " pn-files-full" : ""}`} onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "f" && (e.preventDefault(), startFind())}>
      <div className="pn-file-tabs" role="tablist" aria-label={t("workspace.files")}>
        {full && (
          <IconButton
            icon={treeHidden ? PanelLeftOpen : PanelLeftClose}
            label={treeHidden ? t("explorer.showTree") : t("explorer.hideTree")}
            onPress={() => setTreeHidden(!treeHidden)}
          />
        )}
        {!full && (
          <button role="tab" aria-selected={shown === null} className="pn-file-tab" onClick={() => setShown(null)}>
            {t("workspace.files")}
          </button>
        )}
        {open.map((path) => (
          <span key={path} className="pn-file-tab" role="presentation" data-selected={shown === path || undefined}>
            <button role="tab" aria-selected={shown === path} onClick={() => setShown(path)}>
              <FileIcon path={path} size={12} />
              <span className="pn-truncate">{baseName(path)}</span>
            </button>
            {dirty(path) ? (
              <button className="pn-dirty" aria-label={t("explorer.closeFile", { name: baseName(path) })} title={t("explorer.unsaved")} onClick={() => askClose(path)}>
                <span aria-hidden />
              </button>
            ) : (
              <IconButton icon={X} label={t("explorer.closeFile", { name: baseName(path) })} onPress={() => askClose(path)} />
            )}
          </span>
        ))}
        <span className="pn-grow" />
        <IconButton icon={full ? Minimize2 : Maximize2} label={full ? t("explorer.exitFull") : t("explorer.full")} onPress={() => setFull(!full)} />
      </div>
      <div className="pn-files-body">
        {full && !treeHidden && sidebar}
        <div className="pn-file-main">{body}</div>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} label={t("workspace.files")} onClose={() => setMenu(null)} />}
      {dialog}
    </div>
  )
}

function FileView({ path, doc, saving, dirty, local, changed, reveal, onRevealed, onText, onSave, onOpenInApp, onShowChanges }: {
  path: string
  doc: Doc | undefined
  saving: boolean
  dirty: boolean
  local: boolean
  changed: boolean
  reveal: { line: number; start: number; end: number } | null
  onRevealed: () => void
  onText: (text: string) => void
  onSave: () => void
  onOpenInApp: () => void
  onShowChanges: () => void
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  const ready = doc?.state === "ready" ? doc : null
  // A match from Find: selected once the text is there.
  useEffect(() => {
    if (!reveal || !ready || !area.current) return
    const [from, to] = lineRange(ready.text, reveal.line, reveal.start, reveal.end)
    area.current.focus()
    area.current.setSelectionRange(from, to)
    const lineHeight = Number.parseFloat(getComputedStyle(area.current).lineHeight) || 18
    area.current.scrollTop = Math.max(0, (reveal.line - 3) * lineHeight)
    onRevealed()
  }, [reveal, ready, onRevealed])
  return (
    <div className="pn-file">
      <div className="pn-file-head">
        <FileIcon path={path} />
        <span className="pn-grow pn-mono pn-truncate">{path}</span>
        {dirty && <span className="pn-muted">{t("explorer.unsaved")}</span>}
        {ready && (
          <Button size="sm" variant={dirty ? "primary" : "secondary"} isDisabled={!dirty || saving} onPress={onSave}>
            <Save size={14} aria-hidden /> {saving ? t("explorer.saving") : t("explorer.save")}
          </Button>
        )}
        {local && (
          <Button size="sm" variant="ghost" onPress={onOpenInApp}>
            {t("explorer.openInApp")}
          </Button>
        )}
        {changed && (
          <Button size="sm" variant="ghost" onPress={onShowChanges}>
            {t("explorer.showChanges")}
          </Button>
        )}
      </div>
      {(!doc || doc.state === "loading") && <Loading />}
      {doc?.state === "cant" && <Empty title={t("explorer.cantShow")} />}
      {ready && (
        <textarea
          ref={area}
          className="pn-editor"
          aria-label={path}
          spellCheck={false}
          value={ready.text}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && !e.shiftKey && (e.preventDefault(), onSave())}
        />
      )}
    </div>
  )
}
