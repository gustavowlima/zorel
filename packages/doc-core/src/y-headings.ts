// The headings of a page read straight from its Y fragment (no schema, no editor): what the link picker lists for pages that
// are not open, and what tells a link whether its target still exists.
import * as Y from "yjs"
import { fieldOf } from "./pages-y"
import type { Heading } from "./block-ids"

const textOf = (node: Y.XmlElement | Y.XmlText | Y.XmlFragment | Y.XmlHook): string => {
  if (node instanceof Y.XmlText) return node.toDelta().map((op: { insert?: unknown }) => (typeof op.insert === "string" ? op.insert : "")).join("")
  if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) return node.toArray().map(textOf).join("")
  return ""
}

/** The headings (with an id) of a page, in order, including those inside quotes, lists and sections. */
export function headingsOfPage(doc: Y.Doc, pageId: string): Heading[] {
  const out: Heading[] = []
  const visit = (node: Y.XmlElement | Y.XmlText | Y.XmlFragment | Y.XmlHook) => {
    if (node instanceof Y.XmlElement && node.nodeName === "heading") {
      const id = node.getAttribute("id")
      if (typeof id === "string" && id) out.push({ id, level: Number(node.getAttribute("level") ?? 1), text: textOf(node) })
    }
    if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) node.toArray().forEach(visit)
  }
  visit(doc.getXmlFragment(fieldOf(pageId)))
  return out
}

/** Whether a link's target is there: the page is in the list, and the block (when named) is a heading of it. */
export function targetExists(doc: Y.Doc, pages: readonly { id: string }[], ref: { page?: string; block?: string }): boolean {
  const page = ref.page ?? pages[0]?.id
  if (!page || !pages.some((each) => each.id === page)) return false
  return !ref.block || headingsOfPage(doc, page).some((heading) => heading.id === ref.block)
}
