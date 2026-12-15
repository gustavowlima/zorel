// Deep link arrival (`#/artifacts/<id>?page=&block=&section=`): which page to open and what to scroll to.
import type { Editor } from "@tiptap/core"
import type { EditorFocus } from "../../shell/types"
import { revealHeading } from "./pages/use-headings"

export interface Arrival {
  page?: string
  block?: string
  /** 0 = the top of the page, n = the nth heading (a section id `s<n>`). */
  section?: number
}

/** A section id is `<pageId>/<sectionId>` (or a bare `<sectionId>`, the current page); its page wins over `page`. */
export function arrivalOf(focus: EditorFocus): Arrival {
  const out: Arrival = {}
  if (focus.page) out.page = focus.page
  if (focus.block) out.block = focus.block
  if (focus.section) {
    const slash = focus.section.indexOf("/")
    const id = slash < 0 ? focus.section : focus.section.slice(slash + 1)
    const n = /^s(\d+)$/.exec(id)?.[1]
    if (slash > 0) out.page = focus.section.slice(0, slash)
    if (n !== undefined) out.section = Number(n)
  }
  return out
}

/** Scrolls the nth heading of the page (or the top) into view and flashes it. */
export function revealSection(editor: Editor, n: number): void {
  const el = n === 0 ? null : editor.view.dom.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")[n - 1]
  if (!el) return void editor.view.dom.scrollIntoView?.({ block: "start" })
  el.scrollIntoView({ block: "start", behavior: "smooth" })
  el.classList.add("doc-flash")
  setTimeout(() => el.classList.remove("doc-flash"), 1600)
}

export const reveal = (editor: Editor, to: Arrival): void => {
  if (to.block) revealHeading(editor, to.block)
  else if (to.section !== undefined) revealSection(editor, to.section)
}
