// The document editor (spec 044): Tiptap on doc-core's schema, bound to the live room's Y.Doc (Collaboration) with carets
// of the others (CollaborationCaret). Without a room (a viewer, an old version) it is empty and read-only; the shell gives
// an old version as a room whose doc holds that version. The shell draws everything around it.
import type { Editor, Node as TiptapNode } from "@tiptap/core"
import Collaboration from "@tiptap/extension-collaboration"
import CollaborationCaret from "@tiptap/extension-collaboration-caret"
import { EditorContent, useEditor } from "@tiptap/react"
import { clipboardTextParser, clipboardTextSerializer, createExtensions, type PMNode } from "@zorel/doc-core"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { caretAwareness } from "./awareness"
import { COMMANDS, isCommand, isTableCommand, TABLE_COMMANDS } from "./commands"
import { imageNodeView } from "./image-view"
import { m } from "./messages"
import { blockText, selectionContext } from "./selection-context"
import { DocToolbar, type Panel, safeHref } from "./toolbar"
import type { EditorProps } from "../../shell/types"

/** The Yjs fragment the document lives in; the server's document adapter uses the same name. */
export const DOC_FIELD = "default"

// The Collaboration extension owns undo and redo (per client), so the kit's own history is switched off.
// Images are drawn by imageNodeView (an artifact's bytes come through the shell).
const baseExtensions = () =>
  createExtensions(() => m("taskDone"), { rich: true }).map((each) =>
    each.name === "starterKit"
      ? each.configure({ undoRedo: false })
      : each.name === "image"
        ? (each as TiptapNode).extend({ addNodeView: () => ({ node }) => imageNodeView(node) })
        : each
  )

const caret = (user: Record<string, unknown>) => {
  const color = String(user.color)
  const el = document.createElement("span")
  el.style.cssText = `border-left:2px solid ${color};margin-left:-1px;margin-right:-1px;position:relative;pointer-events:none;word-break:normal`
  const label = document.createElement("span")
  label.textContent = String(user.name)
  label.style.cssText = `position:absolute;bottom:100%;left:-2px;white-space:nowrap;background:${color};color:#fff;font-size:11px;line-height:1;padding:2px 4px;border-radius:3px 3px 3px 0;user-select:none`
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
  const { room, readOnly, artifact, onSelection, onMenu } = props
  const propsRef = useRef(props)
  propsRef.current = props
  const [panel, setPanel] = useState<Panel>(null)
  const editable = !!room && !readOnly

  const extensions = useMemo(() => {
    const base = baseExtensions()
    if (!room) return base
    return [
      ...base,
      Collaboration.configure({ document: room.doc, field: DOC_FIELD }),
      CollaborationCaret.configure({ provider: { awareness: caretAwareness(room) }, user: { name: "", color: "#000000" }, render: caret })
    ]
  }, [room])

  const editor = useEditor(
    {
      extensions,
      editable,
      immediatelyRender: false,
      editorProps: {
        attributes: { class: "mem-prose", role: "textbox", "aria-multiline": "true", "aria-label": m("editor") },
        clipboardTextParser,
        clipboardTextSerializer
      },
      // What the person selected, for "Pedir ao agente" and the chat panel; nothing selected clears it.
      onSelectionUpdate: ({ editor: current }) => propsRef.current.onSelection(current.state.selection.empty ? null : contextOf(current, propsRef.current))
    },
    [extensions]
  )
  useEffect(() => {
    editor?.setEditable(editable)
  }, [editor, editable])
  useEffect(() => () => onSelection(null), [onSelection])

  const act = useCallback(
    (id: string) => {
      if (!editor) return
      if (id === "ask") onSelection(contextOf(editor, propsRef.current))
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
    [editor, onSelection]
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

  if (!editor) return null
  return (
    <div className="mem-editor" data-artifact={artifact.id}>
      {editable && <DocToolbar editor={editor} panel={panel} onPanel={setPanel} />}
      <div onContextMenu={openMenu}>
        <EditorContent editor={editor} />
      </div>
    </div>
  )
}

const menuLabel = { selection: "menuSelection", block: "menuBlock", link: "menuLink", image: "menuImage", table: "menuTable" } as const
