// The comments drawn on the text (comments.md section 4): an open thread's range is tinted (stronger for the active one and under
// the pointer), its block gets a dot in the margin, a click on either opens the thread, a resolved thread draws nothing. Every
// range is resolved from its Yjs relative positions on each state, so it follows both local and remote edits. A range whose text
// is gone is told to the source once (`gone`), never drawn. The dot is a widget at the start of the text block the range begins in
// (a list item's paragraph, a table cell's), so it sits on that block's first line; it is placed against the top-level block's right
// edge (the block is `position: relative`, the dot `position: absolute` and keeps its natural top).
import { Extension } from "@tiptap/core"
import { type EditorState, Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import type { Thread } from "@zorel/client"
import { isRange, placeOf } from "./comment-anchors"

/** What the marks read and tell: the host's threads, which one is active, a click, and the threads whose text is gone. */
export interface MarkSource {
  threads(): readonly Thread[]
  active(): string | null
  open(id: string): void
  gone(ids: ReadonlySet<string>): void
}

/** Dispatch a transaction with this meta to redraw (the threads or the active one changed). */
export const REFRESH = "doc-comment-marks"
const key = new PluginKey("docCommentMarks")

interface Scan {
  readonly set: DecorationSet
  readonly gone: ReadonlySet<string>
}

const dot = (ids: readonly string[], active: boolean): HTMLElement => {
  const el = document.createElement("span")
  el.className = active ? "doc-cm-dot doc-cm-dot-active" : "doc-cm-dot"
  el.contentEditable = "false"
  el.dataset.comments = ids.join(" ")
  return el
}

const scan = (state: EditorState, source: MarkSource): Scan => {
  const active = source.active()
  const marks: Decoration[] = []
  const gone = new Set<string>()
  const blocks = new Map<number, { size: number; ids: string[] }>()
  const dots = new Map<number, string[]>()
  for (const thread of source.threads()) {
    const place = placeOf(state, thread.anchor)
    if (place === "gone") gone.add(thread.id)
    if (!isRange(place) || thread.status !== "open") continue
    marks.push(Decoration.inline(place.from, place.to, { class: thread.id === active ? "doc-cm doc-cm-active" : "doc-cm", "data-thread": thread.id }, { thread: thread.id }))
    const $ = state.doc.resolve(place.from)
    if ($.depth < 1) continue
    const at = $.before(1)
    const block = blocks.get(at) ?? { size: state.doc.nodeAt(at)!.nodeSize, ids: [] }
    block.ids.push(thread.id)
    blocks.set(at, block)
    const first = $.start($.depth) // the first line of the text block the range begins in
    dots.set(first, [...(dots.get(first) ?? []), thread.id])
  }
  for (const [at, { size, ids }] of blocks) marks.push(Decoration.node(at, at + size, { class: "doc-cm-block", "data-comments": ids.join(" ") }))
  for (const [at, ids] of dots) marks.push(Decoration.widget(at, () => dot(ids, ids.includes(active ?? "")), { side: -1, key: `${ids.join(" ")}${ids.includes(active ?? "") ? "!" : ""}`, ignoreSelection: true }))
  return { set: DecorationSet.create(state.doc, marks), gone }
}

export const CommentMarks = Extension.create<{ source: MarkSource | null }>({
  name: "commentMarks",
  addOptions: () => ({ source: null }),
  addProseMirrorPlugins() {
    const source = this.options.source
    if (!source) return []
    let cache: { doc: unknown; threads: readonly Thread[]; active: string | null; scan: Scan } | undefined
    const current = (state: EditorState): Scan => {
      const threads = source.threads()
      const active = source.active()
      if (cache && cache.doc === state.doc && cache.threads === threads && cache.active === active) return cache.scan
      cache = { doc: state.doc, threads, active, scan: scan(state, source) }
      return cache.scan
    }
    let told = ""
    const tell = (state: EditorState) => {
      const ids = [...current(state).gone].sort()
      const as = ids.join(",")
      if (as === told) return
      told = as
      source.gone(new Set(ids))
    }
    return [
      new Plugin({
        key,
        // A transaction with the REFRESH meta is only a nudge: the scan is keyed by the document, the threads and the active thread.
        props: {
          decorations: (state) => current(state).set,
          handleClick: (view, pos) => {
            const hit = current(view.state).set.find(pos, pos).filter((d) => d.from <= pos && pos <= d.to && "thread" in d.spec)
            const last = hit[hit.length - 1]
            if (last) source.open(String((last.spec as { thread: string }).thread))
            return false // the click still places the caret
          },
          handleDOMEvents: {
            // The margin dot is a widget: a click on it opens its first thread.
            click: (_view, event) => {
              const el = event.target instanceof Element ? event.target.closest(".doc-cm-dot") : null
              const id = el?.getAttribute("data-comments")?.split(" ")[0]
              if (id) source.open(id)
              return !!id
            }
          }
        },
        view: (view) => {
          tell(view.state)
          return { update: (next) => tell(next.state) }
        }
      })
    ]
  }
})
