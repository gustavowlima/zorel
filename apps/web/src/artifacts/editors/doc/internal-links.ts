// Links to a page or a section of this document (or of another one): a click goes there, and a link whose page or section is
// gone is drawn as a quiet "broken link". The address is `zorel://artifact/<id>#page=…&block=…` (doc-core's links.ts).
import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { parseRef, type Ref } from "@zorel/doc-core"
import { m } from "./messages"

export interface LinkOptions {
  readonly artifactId: string
  /** Whether a target in THIS document exists (pages and headings); the check runs on every change. */
  exists: (ref: Ref) => boolean
  /** The person followed a link: inside this document it switches page and scrolls; another artifact opens. */
  go: (ref: Ref) => void
}

export const linkCheckKey = new PluginKey<DecorationSet>("internalLinks")
/** Set on a transaction to make the broken-link marks be computed again (a page was deleted). */
export const RECHECK = "recheckLinks"

const broken = (doc: import("@tiptap/pm/model").Node, options: LinkOptions): DecorationSet => {
  const marks: Decoration[] = []
  doc.descendants((node, pos) => {
    for (const mark of node.marks) {
      if (mark.type.name !== "link") continue
      const ref = parseRef(String(mark.attrs.href))
      if (ref && ref.artifact === options.artifactId && !options.exists(ref)) marks.push(Decoration.inline(pos, pos + node.nodeSize, { class: "zr-link-broken", "data-broken": "", "data-broken-label": m("linkBroken") }))
    }
  })
  return DecorationSet.create(doc, marks)
}

export const InternalLinks = Extension.create<LinkOptions>({
  name: "internalLinks",
  addProseMirrorPlugins() {
    const options = this.options
    return [
      new Plugin<DecorationSet>({
        key: linkCheckKey,
        state: {
          init: (_config, state) => broken(state.doc, options),
          apply: (tr, old) => (tr.docChanged || tr.getMeta(RECHECK) ? broken(tr.doc, options) : old)
        },
        props: {
          decorations: (state) => linkCheckKey.getState(state),
          handleClick: (_view, _pos, event) => {
            const anchor = (event.target as HTMLElement).closest("a")
            const ref = anchor ? parseRef(anchor.getAttribute("href") ?? "") : null
            if (!ref || event.button !== 0) return false
            event.preventDefault()
            if (!anchor!.hasAttribute("data-broken") && !anchor!.classList.contains("zr-link-broken")) options.go(ref)
            return true
          }
        }
      })
    ]
  }
})
