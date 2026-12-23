// The meeting notes editor: the docs editor's schema, styles and and slash menu, without the
// room, comments or artifact-bound blocks. A statement's citation is a link `zorel:segment/3,5` whose text is an arrow: drawn as the time
// it was said, it shows the transcript lines on hover and goes to them on click.
import { EditorContent, useEditor } from "@tiptap/react"
import { type Editor, Extension } from "@tiptap/core"
import { Plugin } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { clipboardTextParser, clipboardTextSerializer, createExtensions, markdownOf, treeOf } from "@zorel/doc-core"
import type { Segment } from "@zorel/client"
import { FloatingPanel } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { createSlashView } from "../../artifacts/editors/doc/slash-menu"
import { DocFind } from "../../artifacts/editors/doc/find"
import { SlashCommand } from "../../artifacts/editors/doc/slash"
import { m } from "../../artifacts/editors/doc/messages"
import "../../artifacts/editors/doc/doc.css"
import { mm } from "./meeting-bot-messages"
import { timestamp } from "./meeting-transcript"

const SEGMENT_LINK = "zorel:segment/"
const REFERENCE = `a[href^='${SEGMENT_LINK}']`

/** Notes written before citations were links carry `[#3] [#6]` as text: the same one link per statement the server writes now. */
export const linkReferences = (markdown: string) =>
  markdown.replace(/(?:[ \t]*\[#\d+\])+/g, (group) => ` [↗](zorel:segment/${[...group.matchAll(/\d+/g)].map((n) => n[0]).join(",")})`)

/** The segments a `zorel:segment/3,5` link cites (1-based, as the notes write them). */
export const referenced = (href: string, segments: readonly Segment[]) => {
  const numbers = new Set(href.replace(SEGMENT_LINK, "").split(",").map(Number))
  return segments.filter((segment) => numbers.has(segment.seq + 1) && !segment.gap && segment.text.trim())
}

/** Gives each citation arrow the time it stands for (`data-time`, drawn by meeting-bot.css). The saved text keeps the arrow. */
const citationTimes = (segments: () => readonly Segment[]) => Extension.create({
  name: "citationTimes",
  addProseMirrorPlugins: () => [new Plugin({
    props: {
      decorations: ({ doc }) => {
        const times: Decoration[] = []
        doc.descendants((node, pos) => {
          const href: unknown = node.text === "↗" && node.marks.find((mark) => mark.type.name === "link")?.attrs.href
          if (typeof href !== "string" || !href.startsWith(SEGMENT_LINK)) return
          const [first, ...rest] = referenced(href, segments())
          if (first) times.push(Decoration.inline(pos, pos + node.nodeSize, { "data-time": `${timestamp(first.startMs)}${rest.length ? ` +${rest.length}` : ""}` }))
        })
        return DecorationSet.create(doc, times)
      }
    }
  })]
})

interface Props {
  markdown: string
  label: string
  editable: boolean
  segments: readonly Segment[]
  /** The editor once it exists (null when it goes), for the find bar that sits outside the scroll area. */
  onReady?: (editor: Editor | null) => void
  onChange: (markdown: string) => void
  /** A citation was pressed: the first segment it points at, or the line chosen among several. */
  onCite: (seq: number) => void
}

export function NotesEditor({ markdown, label, editable, segments, onReady, onChange, onCite }: Props) {
  const said = useRef(segments)
  said.current = segments
  const editor = useEditor({
    extensions: [...createExtensions(() => m("taskDone"), { rich: true }), DocFind, citationTimes(() => said.current), SlashCommand.configure({ panel: () => {}, facts: () => ({}), view: createSlashView, dataTable: () => {}, skip: ["dataTable", "image", "embed", "link", "pageLink", "updated", "creator", "created", "today", "lastEditor"] })],
    content: treeOf(markdown, true),
    editable,
    immediatelyRender: false,
    editorProps: { attributes: { class: "mem-prose notes-prose", role: "textbox", "aria-multiline": "true", "aria-label": label }, clipboardTextParser, clipboardTextSerializer },
    // block ids are the docs' link targets; notes have none to point at, so they stay out of the saved text
    onUpdate: ({ editor: current }) => onChange(markdownOf(current).replace(/ ?<!--zid:[a-z0-9]+-->/g, ""))
  })
  useEffect(() => void editor?.setEditable(editable, false), [editor, editable])
  useEffect(() => {
    onReady?.(editor)
    return () => onReady?.(null)
  }, [editor])
  // The transcript arrives in pages: the same state drawn again shows the times it did not have yet. Not a transaction: any one,
  // even empty, lets the schema add its block ids, and the notes would save by being opened.
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.updateState(editor.state)
  }, [editor, segments.length])
  const [cited, setCited] = useState<{ at: Element; lines: Segment[] } | null>(null)
  if (!editor) return null
  const show = (event: { target: EventTarget }) => {
    const link = event.target instanceof Element ? event.target.closest(REFERENCE) : null
    if (!link) return
    const lines = referenced(link.getAttribute("href") ?? "", segments)
    if (lines.length) setCited({ at: link, lines })
  }
  const goTo = (seq: number) => {
    setCited(null)
    onCite(seq)
  }
  const press = (event: { target: EventTarget; preventDefault: () => void }) => {
    const link = event.target instanceof Element ? event.target.closest(REFERENCE) : null
    if (!link) return
    event.preventDefault()
    const [first] = referenced(link.getAttribute("href") ?? "", segments)
    if (first) goTo(first.seq)
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: event delegation for the citation links inside; each is a real link, and the click goes to the transcript instead of navigating
    <div className="doc-editor notes-editor relative h-full" onMouseOver={show} onFocus={show} onClick={press}>
      <EditorContent editor={editor} className="h-full" />
      {cited && (
        <FloatingPanel anchor={cited.at} placement="bottom-start" gap={4} onDismiss={() => setCited(null)} className="grid max-w-md gap-0.5 text-small" aria-label={mm("reference")}>
          {cited.lines.map((line) => (
            <button key={line.seq} type="button" className="cursor-default rounded-item px-2 py-1.5 text-left hover:bg-hover" onClick={() => goTo(line.seq)}>
              <span className="text-fg-muted tabular-nums">{timestamp(line.startMs)}{line.speaker ? ` · ${line.speaker}` : ""}</span><br />{line.text}
            </button>
          ))}
        </FloatingPanel>
      )}
    </div>
  )
}
