// The Files tab (apps/desktop/src/screens/chat/files.rs): the project's files as a tree, folders first, what the chat's
// turns changed marked (A/M/D, and on the folders holding it); a search keeps what matches. A file opens as a tab after
// the tree's own and is edited in place: unsaved marks the tab, Ctrl/⌘+S saves through the engine (asking first when the
// file changed on disk), closing an unsaved file asks. A row's right-click: open, open in app, show changes, reveal,
// make a file, rename, move to Zorel's trash (Undo under the tree), add to chat, copy path. Drag rows onto a folder to
// move them. The button at the end of the tabs takes the editor full window, where the sidebar also searches the files.
// ponytail: the editor is a plain text area (no syntax colours, folding or indent guides); a code editor widget is the
// upgrade when it is asked for.
import { kindOfFile } from "@zorel/client"
import { engine } from "../../../engine"
import { ContentView, EDITABLE } from "../../../components/viewers"
import { chatFileSource } from "./file-source"
import { t } from "@zorel/i18n"
import { Button, IconButton, SearchField, Segmented, Splitter, cx } from "@zorel/ui"
import { ChevronDown, ChevronRight, Maximize, Collapse, PanelLeft, Refresh, Save, Close } from "@zorel/icons"
import { useEffect, useMemo, useRef, useState } from "react"
import { useResource } from "../../../state/resource"
import { IS_MAC } from "../../../shell/platform"
import { useShortcut } from "../../../shell/shortcuts"
import { FindView, type FindMatch } from "./find"
import { VirtualRows } from "../../../components/virtual-rows"
import { goneWith, lineRange, movable, type Row } from "./files-tree"
import { Choice, ContextMenu, TextPrompt, type ContextItem } from "./overlays"
import type { ChangedTurn } from "./types"
import { baseName, Empty, FileIcon, MONO, parentOf, StatusMark, TAB_CHIP, TabChip, TabLabel, Text } from "./ui"
import { Loading, Failed } from "../../../components/loaded"
import { useFileTree } from "./use-file-tree"
import { useOpenDocs, type Doc } from "./use-open-docs"
import { useSelection } from "./use-selection"

/** What floats over the tab: a row's menu or a dialog, never both. */
type Overlay = { kind: "menu"; x: number; y: number; items: ContextItem[] } | { kind: "dialog"; node: React.ReactNode } | null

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
  const list = files.state.kind === "ready" ? files.state.data : undefined
  const { rows, openFolders, searching, query, setQuery, toggleFolder } = useFileTree(list)
  const { open, shown, setShown, docs, docsRef, readDoc, openFile, closeFile, follow, patchReady, dirty } = useOpenDocs(chatId, version, files.reload)
  const [{ selected, cursor }, select] = useSelection()
  const [error, setError] = useState<string | null>(null)
  const [trashed, setTrashed] = useState<{ id: string; count: number } | null>(null)
  const [full, setFull] = useState(false)
  const [treeHidden, setTreeHidden] = useState(false)
  const [treeWidth, setTreeWidth] = useState(TREE_DEFAULT)
  const [side, setSide] = useState<"files" | "find">("files")
  const [findSignal, setFindSignal] = useState(0)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [reveal, setReveal] = useState<{ path: string; line: number; start: number; end: number } | null>(null)
  const dragged = useRef<string[]>([])
  const panel = useRef<HTMLDivElement>(null)

  const changed = (path: string) => list?.some((f) => f.path === path && f.status !== null) ?? false
  const showDialog = (node: React.ReactNode) => setOverlay({ kind: "dialog", node })
  const closeOverlay = () => setOverlay(null)

  // ---------- documents ----------
  const askClose = (path: string) => {
    if (!dirty(path)) return closeFile(path)
    showDialog(
      <Choice
        title={t("explorer.unsavedTitle", { name: baseName(path) })}
        body={t("explorer.unsavedBody")}
        onClose={closeOverlay}
        answers={[
          { label: t("explorer.save"), variant: "primary", run: () => void save(path, true) },
          { label: t("explorer.dontSave"), run: () => closeFile(path) },
          { label: t("common.cancel"), variant: "ghost" }
        ]}
      />
    )
  }
  const write = async (path: string, text: string, thenClose: boolean) => {
    patchReady(path, { saving: true })
    try {
      await engine.panels.writeFile(chatId, path, text)
      setError(null)
      if (thenClose) return closeFile(path)
      patchReady(path, { saved: text, saving: false })
    } catch (e) {
      console.warn("save", path, e)
      setError(t("explorer.saveFailed"))
      patchReady(path, { saving: false })
    }
  }
  // Before the write the file as it is on disk is read: changed since it was read or saved, the person decides.
  const save = async (path: string, thenClose = false) => {
    const doc = docsRef.current[path]
    if (doc?.state !== "ready" || doc.saving) return
    const { text, saved } = doc
    patchReady(path, { saving: true })
    let onDisk: string | null = null
    try {
      onDisk = (await engine.panels.readFile(chatId, path)).contents
    } catch {
      onDisk = null // a file that can't be read here (binary, over 1 MB, gone) can't be compared: it is written
    }
    if (onDisk !== null && onDisk !== saved) {
      patchReady(path, { saving: false })
      showDialog(
        <Choice
          title={t("explorer.changedTitle", { name: baseName(path) })}
          body={t("explorer.changedBody")}
          onClose={closeOverlay}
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
        select({ type: "reset" })
        files.reload()
      }
    } catch (e) {
      console.warn("fs", op.op, e)
      setError(t("explorer.failed"))
    }
  }
  const trash = (paths: string[]) => paths.length > 0 && void fs({ op: "delete", paths })
  const moveInto = (target: string, paths: string[]) => {
    const moving = movable(target, paths)
    if (moving.length > 0) void fs({ op: "move", paths: moving, to: target })
  }
  const fullPath = (path: string) => (folder ? `${folder}/${path}` : path)
  const copy = (text: string) => navigator.clipboard?.writeText(text).catch((e: unknown) => console.warn("copy", e))

  const newFileIn = (dir: string) =>
    showDialog(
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
        onClose={closeOverlay}
      />
    )
  const renameIn = (path: string) =>
    showDialog(
      <TextPrompt
        title={t("explorer.rename")}
        initial={baseName(path)}
        label={t("explorer.rename")}
        confirm={t("explorer.rename")}
        accept={(v) => v !== "" && !v.includes("/")}
        onSubmit={(v) => void fs({ op: "rename", path, to: parentOf(path) === "" ? v : `${parentOf(path)}/${v}` })}
        onClose={closeOverlay}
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

  // Mod+Shift+F with the focus in the panel opens Find in files.
  useShortcut("findInFiles", startFind, { target: panel })

  // ---------- the tree ----------
  const activate = (row: Row) => (row.folder ? toggleFolder(row.path) : openFile(row.path))
  const clickRow = (row: Row, event: React.MouseEvent) => {
    const toggle = event.metaKey || event.ctrlKey
    const extend = !toggle && event.shiftKey
    select({ type: "click", path: row.path, rows, toggle, extend })
    if (!toggle && !extend) activate(row)
  }
  const stepCursor = (delta: number, extend: boolean) => select({ type: "step", delta, extend, rows })
  const treeKey = (event: React.KeyboardEvent) => {
    const focused = cursor ?? selected[0]
    const row = rows.find((r) => r.path === focused)
    if (event.key === "F2" || (IS_MAC && event.key === "Enter" && !event.shiftKey)) {
      if (focused && selected.length <= 1) renameIn(focused)
    } else if (event.key === "ArrowDown") stepCursor(1, event.shiftKey)
    else if (event.key === "ArrowUp") stepCursor(-1, event.shiftKey)
    else if (event.key === "Home") stepCursor(-rows.length, event.shiftKey)
    else if (event.key === "End") stepCursor(rows.length, event.shiftKey)
    else if (event.key === "Enter" && row) {
      select({ type: "only", path: row.path })
      activate(row)
    } else if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && row?.folder) toggleFolder(row.path, event.key === "ArrowRight")
    else if (event.key === "Delete" || event.key === "Backspace") trash(selected.length > 0 ? selected : focused ? [focused] : [])
    else if (event.key === "Escape") select({ type: "clear" })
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
    setOverlay({ kind: "menu", x: event.clientX, y: event.clientY, items })
  }

  const treeView = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2 px-3 py-2">
        <SearchField fill label={t("explorer.search")} value={query} onChange={setQuery} />
        <IconButton icon={Refresh} label={t("common.reload")} onPress={files.reload} />
      </div>
      {error && (
        <Text tone="error" role="alert" className="p-4">
          {error}
        </Text>
      )}
      {trashed && (
        <div className="flex items-center gap-2 border-y border-border bg-surface px-4 py-2" role="status">
          <span className="min-w-0 flex-1">{t("explorer.deleted", { count: trashed.count })}</span>
          <Button size="sm" variant="ghost" onPress={() => void fs({ op: "restore", id: trashed.id })}>
            {t("explorer.undo")}
          </Button>
        </div>
      )}
      {files.state.kind === "loading" && <Loading />}
      {files.state.kind === "failed" && <Failed detail={t("common.loadFailedHint")} onRetry={files.reload} />}
      {files.state.kind === "ready" && rows.length === 0 && <Text className="p-4">{searching ? t("explorer.noMatch") : t("workspace.noFolderHint")}</Text>}
      {files.state.kind === "ready" && rows.length > 0 && (
        <VirtualRows
          own
          items={rows}
          getKey={(row) => row.path}
          estimate={TREE_ROW_PX}
          rowRole="none"
          reveal={cursor === null ? undefined : rows.findIndex((r) => r.path === cursor)}
          label={t("explorer.label")}
          className="flex-1 overflow-y-auto px-1 pb-2 outline-none"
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
            const isOpen = row.folder && (searching || openFolders.has(row.path))
            const pick = selected.includes(row.path)
            return (
              // biome-ignore lint/a11y/useFocusableInteractive: the tree container owns focus and the keyboard cursor; rows only show it with data-cursor.
              // biome-ignore lint/a11y/useKeyWithClickEvents: the tree container handles the keys (arrows, Enter) for the cursor row.
              <div
                role="treeitem"
                aria-level={row.depth + 1}
                aria-expanded={row.folder ? isOpen : undefined}
                aria-selected={pick}
                data-cursor={cursor === row.path || undefined}
                draggable
                className="flex h-(--control-h-sm) cursor-default items-center gap-1.5 rounded-row pr-2 text-fg-secondary hover:bg-hover aria-selected:bg-select aria-selected:text-fg data-[cursor]:outline-1 data-[cursor]:outline-select-line"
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
                {row.folder ? isOpen ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden /> : <span className="w-3.5 flex-none" />}
                <FileIcon path={row.path} folder={row.folder} />
                <span className="min-w-0 flex-1 truncate">{row.node.name}</span>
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
    <div className="relative flex min-h-0 flex-none flex-col border-r border-border" style={{ width: treeWidth }}>
      <div className="px-3 pt-2">
        {/* biome-ignore lint/a11y/useValidAriaRole: `role` is the Segmented component's own variant prop, not an ARIA role. */}
        <Segmented role="tabs" label={t("explorer.label")} value={side} onChange={(id) => (setSide(id as "files" | "find"), id === "find" && setFindSignal((n) => n + 1))}
          options={[{ id: "files", label: t("workspace.files") }, { id: "find", label: t("explorer.find") }]} />
      </div>
      {side === "files" ? treeView : <FindView chatId={chatId} focusSignal={findSignal} onOpen={openMatch} />}
      <Splitter label={t("explorer.resizeTree")} edge="right" value={treeWidth} min={TREE_MIN} max={TREE_MAX} onChange={setTreeWidth} />
    </div>
  ) : null

  const doc = shown ? docs[shown] : undefined
  const body = shown ? (
    <FileView
      chatId={chatId}
      version={version}
      path={shown}
      doc={doc}
      saving={doc?.state === "ready" && doc.saving}
      dirty={dirty(shown)}
      local={local}
      changed={changed(shown)}
      reveal={reveal?.path === shown ? reveal : null}
      onRevealed={() => setReveal(null)}
      onText={(text) => patchReady(shown, { text })}
      onSave={() => void save(shown)}
      onOpenInApp={() => void fs({ op: "open", path: shown })}
      onShowChanges={() => showChanges(shown)}
    />
  ) : full ? (
    <Text className="p-4">{t("explorer.noFile")}</Text>
  ) : (
    treeView
  )

  return (
    <div className={cx("flex min-h-0 flex-1 flex-col bg-canvas", full && "fixed inset-0 z-60")} ref={panel}>
      <div className="flex flex-none items-center gap-1 overflow-x-auto border-b border-border px-2 py-1.5" role="tablist" aria-label={t("workspace.files")}>
        {full && (
          <IconButton
            icon={treeHidden ? PanelLeft : PanelLeft}
            label={treeHidden ? t("explorer.showTree") : t("explorer.hideTree")}
            onPress={() => setTreeHidden(!treeHidden)}
          />
        )}
        {!full && (
          <button type="button" role="tab" aria-selected={shown === null} className={cx(TAB_CHIP, "bg-transparent")} onClick={() => setShown(null)}>
            {t("workspace.files")}
          </button>
        )}
        {open.map((path) => (
          <TabChip key={path} role="presentation" selected={shown === path}>
            <TabLabel role="tab" aria-selected={shown === path} onClick={() => setShown(path)}>
              <FileIcon path={path} size={12} />
              <span className="min-w-0 truncate">{baseName(path)}</span>
            </TabLabel>
            {dirty(path) ? (
              <button type="button" className="mx-0.5 inline-flex size-6 items-center justify-center bg-transparent" aria-label={t("explorer.closeFile", { name: baseName(path) })} title={t("explorer.unsaved")} onClick={() => askClose(path)}>
                <span aria-hidden className="size-2 rounded-full bg-fg-secondary" />
              </button>
            ) : (
              <IconButton className="size-6" icon={Close} label={t("explorer.closeFile", { name: baseName(path) })} onPress={() => askClose(path)} />
            )}
          </TabChip>
        ))}
        <span className="min-w-0 flex-1" />
        <IconButton icon={full ? Collapse : Maximize} label={full ? t("explorer.exitFull") : t("explorer.full")} onPress={() => setFull(!full)} />
      </div>
      <div className="flex min-h-0 flex-1">
        {full && !treeHidden && sidebar}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">{body}</div>
      </div>
      {overlay?.kind === "menu" && <ContextMenu x={overlay.x} y={overlay.y} items={overlay.items} label={t("workspace.files")} onClose={closeOverlay} />}
      {overlay?.kind === "dialog" && overlay.node}
    </div>
  )
}

function FileView({ chatId, version, path, doc, saving, dirty, local, changed, reveal, onRevealed, onText, onSave, onOpenInApp, onShowChanges }: {
  chatId: string
  version: number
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
  // Mod+S in the editor saves; always handled, so the browser never opens its own save dialog.
  useShortcut("save", onSave, { target: area })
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
  // The viewer table decides how a file shows; the text kinds keep this panel's own editor (open, edit, save).
  const editable = EDITABLE.has(kindOfFile(path).kind)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `onOpenInApp` is an unstable callback prop; the source is rebuilt only when the file or its version changes.
  const source = useMemo(() => chatFileSource(chatId, path, version, local ? onOpenInApp : undefined), [chatId, path, version, local])
  const editor = ready ? (
    <textarea ref={area} className={cx("min-h-0 w-full flex-1 resize-none overflow-auto border-0 bg-code p-3 text-small leading-[1.5] whitespace-pre text-fg outline-none [tab-size:2]", MONO)} aria-label={path} spellCheck={false} value={ready.text} onChange={(e) => onText(e.target.value)} />
  ) : null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-none items-center gap-2 border-b border-border px-3 py-2">
        <FileIcon path={path} />
        <span className={cx("min-w-0 flex-1 truncate text-small", MONO)}>{path}</span>
        {dirty && <Text as="span">{t("explorer.unsaved")}</Text>}
        {editable && ready && (
          <Button size="sm" variant={dirty ? "primary" : "secondary"} isDisabled={!dirty || saving} onPress={onSave}>
            <Save size={16} aria-hidden /> {saving ? t("explorer.saving") : t("explorer.save")}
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
      {!editable && <ContentView source={source} />}
      {editable && (!doc || doc.state === "loading") && <Loading />}
      {editable && doc?.state === "cant" && <Empty title={t("explorer.cantShow")} />}
      {editable && ready && <ContentView source={source} text={ready.text} editor={editor} />}
    </div>
  )
}
