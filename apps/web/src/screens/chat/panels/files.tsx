// The Files tab (apps/desktop/src/screens/chat/files.rs): the project's files as a tree, folders first, what the chat's
// turns changed marked (A/M/D, a dot on the folders holding it); one search finds names and code. A file opens as a tab after
// the tree's own and is edited in place: unsaved marks the tab, Ctrl/⌘+S saves through the engine (asking first when the
// file changed on disk), closing an unsaved file asks. A row's right-click: open, open in app, show changes, reveal,
// make a file, rename, move to Zorel's trash (Undo under the tree), add to chat, copy path. Drag rows onto a folder to
// move them. Full window keeps the tree beside the editor.
import { kindOfFile } from "@zorel/client"
import { engine } from "../../../engine"
import { ContentView, EDITABLE } from "../../../components/viewers"
import { chatFileSource } from "./file-source"
import { t } from "@zorel/i18n"
import { EmptyRow, Button, IconButton, SearchField, Splitter, cx, dropStyles, fullWindowStyles, startDrag } from "@zorel/ui"
import { ChevronDown, ChevronRight, Close, Collapse, Diff, ExternalLink, FilePlus, Maximize, PanelLeft, Refresh, Save, WrapText } from "@zorel/icons"
import { Fragment, lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react"
import { IS_MAC } from "../../../shell/platform"
import { useShortcut, useShortcutLabel } from "../../../shell/shortcuts"
import { useProjectFiles } from "./context"
import { FindResults, focusResult, useFind, type FindMatch } from "./find"
import { VirtualRows } from "../../../components/virtual-rows"
import { m } from "../messages"
import { ACTIVE_TOOL } from "../../../shell/top-bar"
import type { EditorMemory } from "./code-editor"
import { goneWith, movable, type Row } from "./files-tree"
import { Choice, ContextMenu, TextPrompt, type ContextItem } from "./overlays"
import type { ChangedTurn } from "./types"
import { baseName, FileIcon, parentOf, StatusMark, TAB_CHIP, TabChip, TabLabel, TabStrip, Text, Tool } from "./ui"
import { Loading, Failed } from "../../../components/loaded"
import { useFileTree } from "./use-file-tree"
import { useOpenDocs, type Doc } from "./use-open-docs"
import { useSelection } from "./use-selection"

const CodeEditor = lazy(() => import("./code-editor"))

/** What floats over the tab: a row's menu or a dialog, never both. */
type Overlay = { kind: "menu"; x: number; y: number; items: ContextItem[] } | { kind: "dialog"; node: React.ReactNode } | null

const TREE_MIN = 220
const TREE_MAX = 480
/** A tree row's height before it is measured. */
const TREE_ROW_PX = 32
const TREE_DEFAULT = 300
/** How far each level of the tree steps in. */
const TREE_STEP = 12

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
  const files = useProjectFiles(chatId, projectId, ["projects"])
  const list = files.state.kind === "ready" ? files.state.data : undefined
  const { rows, openFolders, toggleFolder, foldAll } = useFileTree(list)
  const find = useFind(chatId)
  const { open, shown, setShown, docs, docsRef, readDoc, openFile, closeFile, follow, patchReady, dirty } = useOpenDocs(chatId, version, files.reload)
  const [{ selected, cursor }, select] = useSelection()
  const [error, setError] = useState<string | null>(null)
  const [trashed, setTrashed] = useState<{ id: string; count: number } | null>(null)
  const [full, setFull] = useState(false)
  const [treeHidden, setTreeHidden] = useState(false)
  const [treeWidth, setTreeWidth] = useState(TREE_DEFAULT)
  const [findSignal, setFindSignal] = useState(0)
  const searchField = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [reveal, setReveal] = useState<{ path: string; line: number; start: number; end: number } | null>(null)
  const dragged = useRef<string[]>([])
  const [over, setOver] = useState<string | null>(null) // the folder the dragged files would land in
  const panel = useRef<HTMLDivElement>(null)
  // Coming back to a tab finds the file as it was left; closing the tab forgets it.
  const id = useId()
  const [memory] = useState<EditorMemory>(() => ({ id, texts: new Map() }))
  useEffect(() => {
    for (const path of memory.texts.keys()) if (!open.includes(path)) memory.texts.delete(path)
  }, [open, memory])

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
          { label: t("common.cancel") },
          { label: t("explorer.dontSave"), run: () => closeFile(path) },
          { label: t("explorer.save"), variant: "primary", run: () => void save(path, true) }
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
            { label: t("common.cancel") },
            { label: t("explorer.loadDisk"), run: () => readDoc(path) },
            { label: t("explorer.overwrite"), variant: "danger", run: () => void write(path, text, thenClose) }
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
  /** Opens a file from outside the tree, and marks it there with its folders open. */
  const openFound = (path: string) => {
    for (let at = parentOf(path); at !== ""; at = parentOf(at)) toggleFolder(at, true)
    select({ type: "only", path })
    openFile(path)
  }
  const openMatch = (match: FindMatch) => {
    openFound(match.path)
    setReveal({ path: match.path, line: match.line, start: match.start, end: match.end })
  }
  const startFind = () => {
    if (full) setTreeHidden(false)
    else setShown(null)
    setFindSignal((n) => n + 1)
  }

  // Mod+Shift+F with the focus in the panel goes to the search.
  useShortcut("findInFiles", startFind, { target: panel })
  useEffect(() => {
    if (findSignal > 0) searchField.current?.select()
  }, [findSignal])
  const searchKey = (event: React.KeyboardEvent) => {
    if (event.key === "Escape" && find.text !== "") find.setText("")
    else if (event.key === "ArrowDown") focusResult(results.current, 1)
    else if (event.key === "Enter") results.current?.querySelector<HTMLElement>("[data-result]")?.click()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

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
  const rowMenu = (row: Pick<Row, "path" | "folder">, event: React.MouseEvent) => {
    event.preventDefault()
    const multi = selected.length > 1 && selected.includes(row.path)
    const paths = multi ? selected : [row.path]
    const items: ContextItem[] = multi
      ? [
          { id: "add", label: t("workspace.addToChat"), run: () => onAddToChat(selected.map((p) => `\`${p}\``).join("\n")) },
          { id: "copy", label: t("explorer.copyPaths"), run: () => copy(selected.map(fullPath).join("\n")) },
          { id: "delete", label: t("explorer.delete"), danger: true, run: () => trash(selected) }
        ]
      : [
          ...(row.folder ? [] : [{ id: "open", label: t("explorer.open"), run: () => openFile(row.path) }]),
          ...(local ? [{ id: "app", label: t("explorer.openInApp"), run: () => void fs({ op: "open", path: row.path }) }] : []),
          ...(!row.folder && changed(row.path) ? [{ id: "changes", label: t("explorer.showChanges"), run: () => showChanges(row.path) }] : []),
          ...(local ? [{ id: "reveal", label: t("explorer.reveal"), run: () => void fs({ op: "reveal", path: row.path }) }] : []),
          { id: "new", label: t("explorer.newFileHere"), separator: true, run: () => newFileIn(row.folder ? row.path : parentOf(row.path)) },
          { id: "rename", label: t("explorer.rename"), run: () => renameIn(row.path) },
          { id: "add", label: t("workspace.addToChat"), separator: true, run: () => onAddToChat(`\`${row.path}\``) },
          { id: "copy", label: t("explorer.copyPath"), run: () => copy(fullPath(row.path)) },
          { id: "rel", label: t("explorer.copyRelative"), run: () => copy(row.path) },
          { id: "delete", label: t("explorer.delete"), danger: true, run: () => trash(paths) }
        ]
    setOverlay({ kind: "menu", x: event.clientX, y: event.clientY, items })
  }

  const searching = find.text.trim() !== ""
  // With no file open there is nothing to switch between: the tree's own bar is the only one.
  const bare = !full && open.length === 0
  const treeView = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cx("mx-3 mb-1 flex h-(--control-h) flex-none items-center gap-0.5 rounded-control bg-field pr-1 touch:h-11", full && "mt-2")}>
        <SearchField
          fill
          size="sm"
          className="min-w-0 border-0 bg-transparent [&_input]:text-small [&_input]:text-ellipsis"
          inputRef={searchField}
          label={t("explorer.search")}
          value={find.text}
          onChange={find.setText}
          onKeyDown={searchKey}
        />
        {searching ? (
          <Tool icon={Close} label={t("select.clear")} onPress={() => (find.setText(""), searchField.current?.focus())} />
        ) : (
          <>
            <Tool icon={FilePlus} label={t("explorer.newFile")} onPress={() => newFileIn("")} />
            <Tool icon={Collapse} label={t("explorer.collapse")} isDisabled={openFolders.size === 0} onPress={foldAll} />
            <Tool icon={Refresh} label={t("common.reload")} onPress={files.reload} />
          </>
        )}
        {bare && <Tool icon={Maximize} label={t("explorer.full")} onPress={() => setFull(true)} />}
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
      {files.state.kind === "ready" && searching && (
        <FindResults ref={results} find={find} files={list ?? []} current={shown} onOpen={openMatch} onOpenFile={openFound} onFileMenu={(path, event) => rowMenu({ path, folder: false }, event)} onLeave={() => searchField.current?.focus()} />
      )}
      {files.state.kind === "ready" && !searching && rows.length === 0 && <Text className="p-4">{t("workspace.noFolderHint")}</Text>}
      {files.state.kind === "ready" && !searching && rows.length > 0 && (
        <VirtualRows
          own
          items={rows}
          getKey={(row) => row.path}
          estimate={TREE_ROW_PX}
          rowRole="none"
          reveal={cursor === null ? undefined : rows.findIndex((r) => r.path === cursor)}
          label={t("explorer.label")}
          className="flex-1 overflow-y-auto px-3 py-1.5 outline-none"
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
            const isOpen = row.folder && openFolders.has(row.path)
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
                className={cx(dropStyles, "relative flex h-8 cursor-default items-center gap-2 rounded-control pr-2 text-small touch:h-11 text-fg-secondary hover:bg-hover aria-selected:bg-select aria-selected:text-fg [[role=tree]:focus-visible_&]:data-[cursor]:outline-1 [[role=tree]:focus-visible_&]:data-[cursor]:outline-border-strong")}
                style={{ paddingLeft: 8 + row.depth * TREE_STEP }}
                onClick={(e) => clickRow(row, e)}
                onContextMenu={(e) => rowMenu(row, e)}
                onDragStart={(e) => {
                  dragged.current = pick ? selected : [row.path]
                  startDrag(e, { data: dragged.current.join("\n"), label: dragged.current.length > 1 ? `${row.node.name} +${dragged.current.length - 1}` : row.node.name })
                }}
                onDragEnd={() => { dragged.current = []; setOver(null) }}
                data-drop={over === row.path ? "over" : undefined}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) }}
                onDragOver={(e) => { if (row.folder && dragged.current.length > 0) { e.preventDefault(); e.stopPropagation(); setOver(row.path) } }}
                onDrop={(e) => {
                  if (!row.folder) return
                  e.preventDefault()
                  e.stopPropagation()
                  setOver(null)
                  moveInto(row.path, dragged.current)
                }}
              >
                {Array.from({ length: row.depth }, (_, level) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a level is its own place.
                  <span key={level} aria-hidden className="absolute inset-y-0 w-px bg-border" style={{ left: 15 + level * TREE_STEP }} />
                ))}
                {row.folder ? isOpen ? <ChevronDown size={14} aria-hidden className="flex-none text-fg-muted" /> : <ChevronRight size={14} aria-hidden className="flex-none text-fg-muted" /> : <FileIcon path={row.path} />}
                <span className="min-w-0 flex-1 truncate">{row.node.name}</span>
                {row.node.status &&
                  (row.folder ? <span role="img" aria-label={t("workspace.modified")} className="mx-1 size-1.5 flex-none rounded-full bg-warning" /> : <StatusMark status={row.node.status} />)}
              </div>
            )
          }}
        />
      )}
    </div>
  )

  // Esc leaves the full window wherever the focus is, but in a field, a menu or a dialog, where it is theirs.
  useEffect(() => {
    if (!full) return
    const leave = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && !(e.target as Element).closest?.("input, textarea, [role=menu], [role=dialog]") && setFull(false)
    window.addEventListener("keydown", leave)
    return () => window.removeEventListener("keydown", leave)
  }, [full])

  // ---------- tabs and the shown file ----------
  const sidebar = full ? (
    <div className="relative flex min-h-0 flex-none flex-col border-r border-border" style={{ width: treeWidth }}>
      {treeView}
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
      memory={memory}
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
    <div className={cx("flex min-h-0 flex-1 flex-col", full && cx(fullWindowStyles, "bg-canvas"))} data-tauri-drag-region={full || undefined} ref={panel}>
      {!bare && <div className={cx("flex flex-none items-center gap-1 px-3 touch:h-11", full ? "h-(--topbar-h) border-b border-border" : "h-8")}>
        {full && <Tool icon={PanelLeft} label={treeHidden ? t("explorer.showTree") : t("explorer.hideTree")} onPress={() => setTreeHidden(!treeHidden)} />}
        <TabStrip label={t("workspace.files")} active={shown}>
        {!full && (
          <button type="button" role="tab" aria-selected={shown === null} data-selected={shown === null || undefined} className={cx(TAB_CHIP, "bg-transparent pr-3")} onClick={() => setShown(null)}>
            {t("workspace.files")}
          </button>
        )}
        {open.map((path) => (
          <TabChip key={path} role="presentation" selected={shown === path} className="group/tab">
            <TabLabel role="tab" aria-selected={shown === path} onClick={() => (setShown(path), select({ type: "click", path, rows, toggle: false, extend: false }))}>
              <FileIcon path={path} size={12} />
              <span className="min-w-0 truncate">{baseName(path)}</span>
            </TabLabel>
            {dirty(path) ? (
              <button type="button" className="inline-flex size-(--control-h-xs) flex-none cursor-default items-center justify-center rounded-control bg-transparent text-fg-secondary hover:bg-hover hover:text-fg" aria-label={t("explorer.closeFile", { name: baseName(path) })} title={t("explorer.unsaved")} onClick={() => askClose(path)}>
                {/* The mark of what isn't saved gives way to the X under the pointer. */}
                <span aria-hidden className="size-2 rounded-full bg-fg-secondary group-hover/tab:hidden group-has-[:focus-visible]/tab:hidden" />
                <Close size={16} aria-hidden className="hidden group-hover/tab:block group-has-[:focus-visible]/tab:block" />
              </button>
            ) : (
              <IconButton className="size-(--control-h-xs)" icon={Close} label={t("explorer.closeFile", { name: baseName(path) })} onPress={() => askClose(path)} />
            )}
          </TabChip>
        ))}
        </TabStrip>
        {full ? <Button variant="ghost" size="sm" onPress={() => setFull(false)}><Collapse size={16} aria-hidden />{t("explorer.exitFull")}</Button> : <Tool icon={Maximize} label={t("explorer.full")} onPress={() => setFull(true)} />}
      </div>}
      <div className="flex min-h-0 flex-1">
        {full && !treeHidden && sidebar}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">{body}</div>
      </div>
      {overlay?.kind === "menu" && <ContextMenu x={overlay.x} y={overlay.y} items={overlay.items} label={t("workspace.files")} onClose={closeOverlay} />}
      {overlay?.kind === "dialog" && overlay.node}
    </div>
  )
}

function FileView({ chatId, version, path, doc, saving, dirty, local, changed, reveal, onRevealed, memory, onText, onSave, onOpenInApp, onShowChanges }: {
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
  memory: EditorMemory
  onText: (text: string) => void
  onSave: () => void
  onOpenInApp: () => void
  onShowChanges: () => void
}) {
  const area = useRef<HTMLDivElement>(null)
  const [wrap, setWrap] = useState(false)
  const shortcut = useShortcutLabel()
  const ready = doc?.state === "ready" ? doc : null
  // Mod+S in the editor saves; always handled, so the browser never opens its own save dialog.
  useShortcut("save", onSave, { target: area })
  // The viewer table decides how a file shows; the text kinds keep this panel's own editor (open, edit, save).
  const editable = EDITABLE.has(kindOfFile(path).kind)
  const source = useMemo(() => chatFileSource(chatId, path, version, local ? onOpenInApp : undefined), [chatId, path, version, local])
  const editor = ready ? (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only stops the editor's own keys from reaching the app; the editor inside has the role.
    <div ref={area} onKeyDown={keepKeys} className="relative flex min-h-0 min-w-0 flex-1">
      <Suspense fallback={<Loading />}>
        <CodeEditor key={path} path={path} value={ready.text} onChange={onText} wrap={wrap} memory={memory} reveal={reveal} onRevealed={onRevealed} />
      </Suspense>
    </div>
  ) : null
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-10 flex-none items-center gap-0.5 pr-3 pl-5 touch:h-11">
        <Breadcrumbs path={path} />
        {editable && dirty && <Tool icon={Save} label={t("explorer.save")} hint={shortcut("save")} className="text-accent-text" isDisabled={saving} onPress={onSave} />}
        {changed && <Tool icon={Diff} label={t("explorer.showChanges")} onPress={onShowChanges} />}
        {editable && ready && <Tool icon={WrapText} label={m("wrapLines")} aria-pressed={wrap} data-active={wrap || undefined} className={ACTIVE_TOOL} onPress={() => setWrap(!wrap)} />}
        {local && <Tool icon={ExternalLink} label={t("explorer.openInApp")} onPress={onOpenInApp} />}
      </div>
      <Inset>
      {!editable && <ContentView source={source} />}
      {editable && (!doc || doc.state === "loading") && <Loading />}
      {editable && doc?.state === "cant" && <EmptyRow title={t("explorer.cantShow")} />}
      {editable && ready && <ContentView source={source} text={ready.text} editor={editor} />}
      </Inset>
    </div>
  )
}

/** The file itself sits on the inset fill. */
const Inset = ({ children }: { children: React.ReactNode }) => <div className="mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-card bg-canvas">{children}</div>

/** Text typed in the editor, and its own find, are not the app's shortcuts (the editor sits in a shadow root, so they can't tell it is a field). */
const keepKeys = (event: React.KeyboardEvent) => {
  const mod = event.metaKey || event.ctrlKey
  if (mod ? event.key.toLowerCase() === "f" && !event.shiftKey : event.key !== "Escape") event.stopPropagation()
}

/** Where the file is: its folders, then its name. */
function Breadcrumbs({ path }: { path: string }) {
  const parts = path.split("/")
  const name = parts.pop()
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 text-small text-fg-muted" title={path}>
      {parts.map((part, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a path's folders keep their places, and two may share a name.
        <Fragment key={at}>
          <span className="min-w-0 truncate">{part}</span>
          <ChevronRight size={12} aria-hidden className="flex-none" />
        </Fragment>
      ))}
      <FileIcon path={path} />
      <span className="min-w-0 flex-none truncate text-fg">{name}</span>
    </div>
  )
}
