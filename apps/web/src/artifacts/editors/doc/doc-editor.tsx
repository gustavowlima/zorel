// The document editor (spec 044): Tiptap on doc-core's schema, bound to the live room's Y.Doc (Collaboration) with carets
// of the others (CollaborationCaret). Without a room (a viewer, an old version) it is empty and read-only; the shell gives
// an old version as a room whose doc holds that version. The shell draws everything around it.
import type { Editor, Node as TiptapNode } from "@tiptap/core"
import Collaboration from "@tiptap/extension-collaboration"
import CollaborationCaret from "@tiptap/extension-collaboration-caret"
import { TextSelection } from "@tiptap/pm/state"
import { EditorContent, ReactNodeViewRenderer, useEditor, useEditorState } from "@tiptap/react"
import { insertPictures, pictureFiles } from "./paste-image"
import { clipboardTextParser, clipboardTextSerializer, createExtensions, fieldOf, headingsOfPage, type PMNode, readPages, type Ref, targetExists } from "@zorel/doc-core"
import { t } from "@zorel/i18n"
import { Close } from "@zorel/icons"
import { IconButton } from "@zorel/ui"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useCommentsHost } from "../../comments/use-comments"
import { togglePagesOpen, usePagesOpen } from "../../shared/pages-open"
import { caretAwareness, inkOn } from "./awareness"
import { CommentBubble } from "./comment-bubble"
import { CommentMarks } from "./comment-marks"
import { useDocComments, useMarkSource } from "./use-doc-comments"
import { COMMANDS, isCommand, isTableCommand, TABLE_COMMANDS, wrapInDetails } from "./commands"
import { type FieldStore, fieldNodeView, newFieldStore, setFacts } from "./field-view"
import { imageNodeView } from "./image-view"
import { EmbedPicker } from "../../shared/embed"
import { EmbedNodeView } from "./embed-view"
import { DataTableNodeView } from "./data-table-view"
import { DataTableContext } from "./data-table/data-table-context"
import { insertDataTable } from "./data-table/create"
import { EmbedPaste } from "./embed-paste"
import { type Arrival, arrivalOf, reveal } from "./focus"
import { m } from "./messages"
import { blockText, selectionContext } from "./selection-context"
import { createSlashView } from "./slash-menu"
import { docPlaceholder } from "./placeholder"
import { SlashCommand } from "./slash"
import { SelectionBubble } from "./bubble"
import { read, write as store } from "../../../platform/local-store"
import { useAskAgent } from "../../shared/use-ask-agent"
import { detailsNodeView } from "./details-view"
import { InternalLinks, RECHECK } from "./internal-links"
import { LinkDialog } from "./link-dialog"
import { LinkPicker, linkTargets } from "./link-picker"
import { createPickerView } from "./link-picker-view"
import type { PagesNavProps } from "./pages/pages-section"
import { PagesNav } from "./pages/pages-section"
import { revealHeading, useActiveHeading, useHeadings } from "./pages/use-headings"
import { usePageActions } from "./pages/use-page-actions"
import { usePages } from "./pages/use-pages"
import { BlockHandles } from "./blocks"
import { DocDock } from "./dock"
import { DocFind, findState, replaceCurrent, replaceEvery, setFind, stepFind } from "./find"
import { usePublishHistory } from "../../shared/history"
import { FindBar, useFindShortcut } from "../../shared/find/find-bar"
import { type Panel, PanelForms, safeHref } from "./panels"
import { usePhone } from "../../../shell/phone-nav"
import type { EditorProps } from "../../shell/types"
import "./doc.css"

/** The Yjs fragment the document lives in; the server's document adapter uses the same name. */
export const DOC_FIELD = "default"
export const WIDE_KEY = "zorel.doc.wide"

// The Collaboration extension owns undo and redo (per client), so the kit's own history is switched off.
// Images are drawn by imageNodeView (an artifact's bytes come through the shell).
const baseExtensions = (fields: FieldStore, artifactId: string) =>
  createExtensions(() => m("taskDone"), { rich: true }).map((each) =>
    each.name === "starterKit"
      ? each.configure({ undoRedo: false })
      : each.name === "image"
        ? (each as TiptapNode).extend({
            // The width a person dragged the picture to (px); absent: its own size, never wider than the page.
            addAttributes() {
              return { ...this.parent?.(), width: { default: null, parseHTML: (el: HTMLElement) => Number(el.getAttribute("width")) || null, renderHTML: (attrs: { width?: number | null }) => (attrs.width ? { width: attrs.width } : {}) } }
            },
            addNodeView: () => ({ node, editor, getPos }) => imageNodeView(node, editor, getPos as () => number | undefined)
          })
        : each.name === "field"
          ? (each as TiptapNode).extend({ addNodeView: () => fieldNodeView(fields) })
          : each.name === "embed"
            ? (each as TiptapNode).extend({ addNodeView: () => ReactNodeViewRenderer(EmbedNodeView) })
          : each.name === "dataTable"
            ? (each as TiptapNode).extend({ addNodeView: () => ReactNodeViewRenderer(DataTableNodeView, { stopEvent: ({ event }) => !/^dr(ag|op)/.test(event.type) }) })
          : each.name === "details"
            ? (each as TiptapNode).extend({ addNodeView: () => detailsNodeView(artifactId) })
            : each
  )

const caret = (user: Record<string, unknown>) => {
  const color = String(user.color)
  const el = document.createElement("span")
  el.className = "doc-caret"
  el.style.setProperty("--caret", color)
  const label = document.createElement("span")
  label.className = "doc-caret-label"
  label.dataset.ink = inkOn(color)
  label.textContent = String(user.name)
  el.append(label)
  return el
}

type Target = "selection" | "block" | "link" | "image" | "table"

const contextOf = (editor: Editor, props: EditorProps) => {
  const { from, to, empty } = editor.state.selection
  const tree = editor.getJSON() as PMNode
  const blockIndex = editor.state.doc.resolve(from).index(0)
  const excerpt = empty ? blockText(tree, blockIndex) : editor.state.doc.textBetween(from, to, "\n")
  return selectionContext({ artifact: props.artifact, tree, blockIndex, excerpt, fallbackLabel: m("selection") })
}

export function DocEditor(props: EditorProps) {
  const { room, readOnly, artifact, onMenu } = props
  const agent = useAskAgent(props)
  const comments = useCommentsHost()
  const markSource = useMarkSource(comments)
  const propsRef = useRef(props)
  propsRef.current = props
  const [panel, setPanel] = useState<Panel>(null)
  const editable = !!room && !readOnly
  // The reading column is 780px; "widen the page" is remembered on this computer and applies to every document.
  const [wide, setWide] = useState(() => read(WIDE_KEY) === "1")
  const toggleWide = () => setWide((on) => (store(WIDE_KEY, on ? "0" : "1"), !on))

  const [finding, setFinding] = useState(false)
  const [findQuery, setFindQuery] = useState("")
  const [matchCase, setMatchCase] = useState(false)
  const fields = useRef<FieldStore>(newFieldStore())
  // The pages live in the room's document; the page being edited decides which fragment the editor binds to.
  const pages = usePages(room?.doc ?? null)
  const field = pages.active ? fieldOf(pages.active.id) : DOC_FIELD
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const goRef = useRef<(ref: Ref) => void>(() => {})
  const [insertSheet] = useState(() => () => void (editorRef.current && insertDataTable(editorRef.current, propsRef.current.artifact).catch((e: unknown) => console.warn("data table was not created", e))))
  const extensions = useMemo(() => {
    const base = [...baseExtensions(fields.current, artifact.id), DocFind, docPlaceholder(), CommentMarks.configure({ source: markSource })]
    if (!room) return base
    const doc = room.doc
    return [
      ...base,
      EmbedPaste.configure({ artifactId: artifact.id }),
      SlashCommand.configure({ panel: setPanel, facts: () => propsRef.current.facts ?? {}, view: createSlashView, dataTable: insertSheet }),
      InternalLinks.configure({ artifactId: artifact.id, exists: (ref) => targetExists(doc, readPages(doc), ref), go: (ref) => goRef.current(ref) }),
      LinkPicker.configure({ targets: () => linkTargets(artifact.id, readPages(doc), (id) => headingsOfPage(doc, id)), view: createPickerView }),
      Collaboration.configure({ document: doc, field }),
      CollaborationCaret.configure({ provider: { awareness: caretAwareness(room) }, user: { name: "", color: "var(--color-accent)" }, render: caret })
    ]
  }, [room, field, artifact.id, markSource])

  const editorRef = useRef<Editor | null>(null)
  const editor = useEditor(
    {
      extensions,
      editable,
      immediatelyRender: false,
      editorProps: {
        attributes: { class: "mem-prose", role: "textbox", "aria-multiline": "true", "aria-label": m("editor") },
        clipboardTextParser,
        clipboardTextSerializer,
        // Escape over a selection closes the floating bar: the caret goes to the selection's end, focus stays in the text.
        // A picture on the clipboard or dropped in: it becomes an image owned by this document.
        handlePaste: (view, event) => {
          const pictures = pictureFiles(event.clipboardData)
          if (pictures.length === 0 || !propsRef.current.artifact) return false
          event.preventDefault()
          void insertPictures(view, pictures, propsRef.current.artifact.id)
          return true
        },
        handleDrop: (view, event) => {
          const pictures = pictureFiles(event.dataTransfer)
          if (pictures.length === 0 || !propsRef.current.artifact) return false
          event.preventDefault()
          void insertPictures(view, pictures, propsRef.current.artifact.id, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos)
          return true
        },
        handleKeyDown: (view, event) => {
          if (event.key !== "Escape" || view.state.selection.empty) return false
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.selection.to)))
          return true
        }
      },
      // What the person selected, for "Pedir ao agente" and the chat panel; nothing selected clears it.
      onSelectionUpdate: ({ editor: current }) => agent.publish(current.state.selection.empty ? null : contextOf(current, propsRef.current))
    },
    [extensions]
  )
  editorRef.current = editor
  // The fields follow the artifact: new facts (a save moved updatedAt) redraw them; "today" is re-read every minute and on focus.
  const facts = props.facts
  useEffect(() => setFacts(fields.current, facts ?? {}), [facts?.creator, facts?.lastEditor, facts?.createdAt, facts?.updatedAt])
  useEffect(() => {
    const refresh = () => setFacts(fields.current, propsRef.current.facts ?? {})
    const timer = setInterval(refresh, 60_000)
    window.addEventListener("focus", refresh)
    return () => (clearInterval(timer), window.removeEventListener("focus", refresh))
  }, [])
  useEffect(() => {
    editor?.setEditable(editable)
  }, [editor, editable])
  // A new, empty document takes the caret at once: the first thing to do with it is to write.
  useEffect(() => {
    if (editor && editable && editor.isEmpty) editor.commands.focus("end", { scrollIntoView: false })
  }, [editor, editable])

  // Layout: the dock's Pages button is the way in (a reader gets a dock with just it); pinned pages float in the margin where the editor is wide enough.
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const [scroller, setScroller] = useState<HTMLElement | null>(null)
  useFindShortcut(root, () => setFinding(true))
  const found = useEditorState({ editor, selector: ({ editor: current }) => (current ? { total: findState(current.state).matches.length, at: findState(current.state).at } : { total: 0, at: 0 }) })
  const past = useEditorState({ editor, selector: ({ editor: current }) => ({ canUndo: !!current?.can().undo?.(), canRedo: !!current?.can().redo?.() }) })
  const history = editor && past && editable ? { ...past, undo: () => void editor.chain().focus().undo().run(), redo: () => void editor.chain().focus().redo().run() } : null
  usePublishHistory(history)
  const pagesOpen = usePagesOpen()
  const phone = usePhone()
  const headings = useHeadings(editor)
  const activeHeading = useActiveHeading(editor, headings, scroller)
  const actions = usePageActions(pages, artifact.id)
  useDocComments(editor, comments, pages)
  const pendingBlock = useRef<Arrival | null>(null)
  goRef.current = (ref) => {
    if (ref.artifact !== artifact.id) {
      window.location.hash = `#/artifacts/${ref.artifact}`
      return
    }
    const page = ref.page ?? pagesRef.current.pages[0]?.id
    if (page && page !== pagesRef.current.active?.id) {
      pendingBlock.current = ref.block ? { block: ref.block } : null
      pagesRef.current.setActive(page)
    } else if (ref.block && editor) revealHeading(editor, ref.block)
  }
  // After a page switch the editor is new: go to the block the link named, and re-check the links against the pages that exist.
  useEffect(() => {
    if (!editor) return
    editor.view.dispatch(editor.state.tr.setMeta(RECHECK, true))
    const to = pendingBlock.current
    if (!to) return
    pendingBlock.current = null
    const timer = setTimeout(() => reveal(editor, to), 80)
    return () => clearTimeout(timer)
  }, [editor, pages.pages])
  // Arrival from a deep link (`?page=&block=&section=`): open the page, then scroll once per distinct focus.
  const arrived = useRef("")
  const focusKey = JSON.stringify(props.focus ?? null)
  useEffect(() => {
    const to = props.focus ? arrivalOf(props.focus) : null
    if (!editor || !to || arrived.current === focusKey || pages.pages.length === 0) return
    arrived.current = focusKey
    if (to.page && to.page !== pagesRef.current.active?.id && pagesRef.current.pages.some((p) => p.id === to.page)) {
      pendingBlock.current = to
      pagesRef.current.setActive(to.page)
    } else {
      const timer = setTimeout(() => reveal(editor, to), 80)
      return () => clearTimeout(timer)
    }
  }, [editor, focusKey, pages.pages])
  const nav: PagesNavProps | null = room
    ? { pages, actions, canEdit: editable, headings, activeHeading, onGo: (page, block) => goRef.current({ artifact: artifact.id, page, block }) }
    : null

  const act = useCallback(
    (id: string) => {
      if (!editor) return
      if (id === "wrapDetails") wrapInDetails(editor)
      else if (id === "ask") agent.publish(contextOf(editor, propsRef.current))
      else if (id === "editLink") setPanel("link")
      else if (id === "imageAlt") setPanel("alt")
      else if (id === "imageRemove") editor.chain().focus().deleteSelection().run()
      else if (id === "removeLink") editor.chain().focus().extendMarkRange("link").unsetLink().run()
      else if (id === "openLink") {
        const href = editor.getAttributes("link").href as string | undefined
        if (href && safeHref(href)) window.open(href, "_blank", "noopener,noreferrer")
      } else if (isCommand(id)) COMMANDS[id].run(editor)
      else if (isTableCommand(id)) TABLE_COMMANDS[id](editor)
    },
    [editor, agent]
  )

  const openMenu = (event: React.MouseEvent) => {
    if (!editor) return
    // The caret moves under the pointer first (the block or the link the menu is about), unless text is selected.
    const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY })
    const under = event.target as HTMLElement
    // An image under the pointer is selected as a whole; its menu is about it.
    if (under.tagName === "IMG" && at && at.inside >= 0) editor.commands.setNodeSelection(at.inside)
    else if (at && editor.state.selection.empty) editor.commands.setTextSelection(at.pos)
    const target: Target = under.tagName === "IMG" ? "image" : under.closest("a") ? "link" : under.closest("td, th") ? "table" : editor.state.selection.empty ? "block" : "selection"
    event.preventDefault()
    onMenu({ x: event.clientX, y: event.clientY, menu: target, target, label: m(menuLabel[target]), onAction: act })
  }

  const closeFind = () => (setFinding(false), setFindQuery(""), setFind(editor!, "", matchCase), void editor?.commands.focus())
  const factsNow = () => propsRef.current.facts ?? {}
  // With text selected the panel opens with it; without, the button just opens or closes the panel.
  const ask = () => agent.ask(editor && !editor.state.selection.empty ? contextOf(editor, propsRef.current) : null)
  if (!editor) return null
  return (
    <div ref={setRoot} className="mem-editor doc-editor" data-artifact={artifact.id} data-wide={wide || undefined}>
      <div className="relative flex min-w-0 flex-1 flex-col overflow-auto" ref={setScroller}>
        {finding && (
          <FindBar
            query={findQuery}
            onQuery={(q) => (setFindQuery(q), setFind(editor, q, matchCase))}
            matchCase={matchCase}
            onMatchCase={(on) => (setMatchCase(on), setFind(editor, findQuery, on))}
            total={found?.total ?? 0}
            at={found?.at ?? 0}
            onStep={(by) => stepFind(editor, by)}
            onClose={closeFind}
            replace={editable ? { onOne: (text) => replaceCurrent(editor, text), onAll: (text) => replaceEvery(editor, text) } : undefined}
          />
        )}
        {editable && panel && panel !== "embed" && panel !== "link" && (
          <div className="doc-panel flex border-b border-border px-(--page-pad) py-2">
            <PanelForms editor={editor} owner={artifact.id} panel={panel} onPanel={setPanel} />
          </div>
        )}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the context menu is a pointer shortcut; the same block actions are in the dock and the slash menu. */}
        <div className="flex-1" onContextMenu={openMenu}>
          <DataTableContext.Provider value={{ docId: artifact.id, editable }}>
            <EditorContent editor={editor} />
          </DataTableContext.Provider>
        </div>
        {editable && panel === "link" && room && <LinkDialog editor={editor} targets={() => linkTargets(artifact.id, readPages(room.doc), (id) => headingsOfPage(room.doc, id))} onClose={() => setPanel(null)} />}
        {editable && panel === "embed" && <EmbedPicker isOpen onClose={() => setPanel(null)} exclude={artifact.id} onPick={(ref) => (setPanel(null), void editor.chain().focus().insertContent({ type: "embed", attrs: { ref } }).run())} />}
        {editable && <BlockHandles editor={editor} />}
        {editable && <SelectionBubble editor={editor} wide={wide} onWide={toggleWide} onPanel={setPanel} onAsk={ask} chatOpen={!!props.chatOpen} onComment={comments?.canComment ? () => comments.startDraft() : undefined} />}
        {!editable && comments?.canComment && <CommentBubble editor={editor} onComment={() => comments.startDraft()} />}
        {editable && <DocDock history={phone ? history : null} actions={{ dataTable: insertSheet }} editor={editor} facts={factsNow} wide={wide} onWide={toggleWide} onPanel={setPanel} onAsk={ask} chatOpen={!!props.chatOpen} />}
      </div>
      {nav && pagesOpen && (
        <aside className="doc-pages-side box-border w-65 flex-none overflow-y-auto border-l border-border px-2 py-3 phone:fixed phone:inset-0 phone:z-40 phone:w-auto phone:border-l-0 phone:bg-canvas phone:pt-[calc(0.75rem+var(--safe-t))] phone:pb-[calc(0.75rem+var(--safe-b))]" aria-label={m("pagesList")}>
          <div className="hidden justify-end phone:flex"><IconButton icon={Close} label={t("common.close")} onPress={togglePagesOpen} /></div>
          <PagesNav {...nav} onGo={(page, block) => (phone && togglePagesOpen(), nav.onGo(page, block))} />
        </aside>
      )}
    </div>
  )
}

const menuLabel = { selection: "menuSelection", block: "menuBlock", link: "menuLink", image: "menuImage", table: "menuTable" } as const
