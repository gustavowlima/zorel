// The meeting notes editor: the docs editor's schema, styles and and slash menu, without the
// room, comments or artifact-bound blocks. A statement's citation is a link `zorel:segment/3,5`: drawn as a small arrow that shows on hover
// and opens the transcript lines it came from.
import { EditorContent, useEditor } from "@tiptap/react"
import type { Editor } from "@tiptap/core"
import { clipboardTextParser, clipboardTextSerializer, createExtensions, markdownOf, treeOf } from "@zorel/doc-core"
import type { Segment } from "@zorel/client"
import { FloatingPanel } from "@zorel/ui"
import { useEffect, useState } from "react"
import { createSlashView } from "../../artifacts/editors/doc/slash-menu"
import { DocFind } from "../../artifacts/editors/doc/find"
import { SlashCommand } from "../../artifacts/editors/doc/slash"
import { m } from "../../artifacts/editors/doc/messages"
import "../../artifacts/editors/doc/doc.css"
import { mm } from "./meeting-bot-messages"

const REFERENCE = "a[href^='zorel:segment/']"
const mark = (at: number) => [Math.floor(at / 60_000), Math.floor(at / 1000) % 60].map((n) => String(n).padStart(2, "0")).join(":")

/** Notes written before citations were links carry `[#3] [#6]` as text: the same one link per statement the server writes now. */
export const linkReferences = (markdown: string) =>
  markdown.replace(/(?:[ \t]*\[#\d+\])+/g, (group) => ` [↗](zorel:segment/${[...group.matchAll(/\d+/g)].map((n) => n[0]).join(",")})`)

/** The segments a `zorel:segment/3,5` link cites (1-based, as the notes write them). */
export const referenced = (href: string, segments: readonly Segment[]) => {
  const numbers = new Set(href.replace("zorel:segment/", "").split(",").map(Number))
  return segments.filter((segment) => numbers.has(segment.seq + 1) && !segment.gap && segment.text.trim())
}

interface Props {
  markdown: string
  label: string
  editable: boolean
  segments: readonly Segment[]
  /** The editor once it exists (null when it goes), for the find bar that sits outside the scroll area. */
  onReady?: (editor: Editor | null) => void
  onChange: (markdown: string) => void
}

export function NotesEditor({ markdown, label, editable, segments, onReady, onChange }: Props) {
  const editor = useEditor({
    extensions: [...createExtensions(() => m("taskDone"), { rich: true }), DocFind, SlashCommand.configure({ panel: () => {}, facts: () => ({}), view: createSlashView, dataTable: () => {}, skip: ["dataTable", "image", "embed", "link", "pageLink", "updated", "creator", "created", "today", "lastEditor"] })],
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
  const [cited, setCited] = useState<{ at: Element; lines: Segment[] } | null>(null)
  if (!editor) return null
  const show = (event: { target: EventTarget }) => {
    const link = event.target instanceof Element ? event.target.closest(REFERENCE) : null
    if (!link) return
    const lines = referenced(link.getAttribute("href") ?? "", segments)
    if (lines.length) setCited({ at: link, lines })
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: event delegation for the citation links inside; each is a real link, and the click only keeps it from navigating
    <div className="doc-editor notes-editor relative h-full" onMouseOver={show} onFocus={show} onClick={(event) => event.target instanceof Element && event.target.closest(REFERENCE) && event.preventDefault()}>
      <EditorContent editor={editor} className="h-full" />
      {cited && (
        <FloatingPanel anchor={cited.at} placement="bottom-start" gap={4} onDismiss={() => setCited(null)} className="grid max-w-md gap-2 text-small" aria-label={mm("reference")}>
          {cited.lines.map((line) => (
            <p key={line.seq} className="m-0"><span className="text-fg-muted tabular-nums">{mark(line.startMs)}{line.speaker ? ` · ${line.speaker}` : ""}</span><br />{line.text}</p>
          ))}
        </FloatingPanel>
      )}
    </div>
  )
}
