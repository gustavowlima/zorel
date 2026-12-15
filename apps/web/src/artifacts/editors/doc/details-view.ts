// How a collapsible section draws in the editor: a chevron button (outside the editable text) before the summary line, and the
// body that the chevron shows or hides. Closed or open is this person's own (fold-store), not the document's.
import type { Node as PMNode } from "@tiptap/pm/model"
import type { NodeViewRenderer } from "@tiptap/core"
import { m } from "./messages"
import { isFolded, setFolded } from "./fold-store"

const CHEVRON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'

export const detailsNodeView = (artifactId: string): NodeViewRenderer => ({ node: first }) => {
  let current: PMNode = first
  const dom = document.createElement("div")
  dom.className = "zr-details"
  dom.setAttribute("data-details", "")
  const toggle = document.createElement("button")
  toggle.type = "button"
  toggle.className = "zr-details-toggle"
  toggle.contentEditable = "false"
  toggle.setAttribute("aria-label", m("detailsToggle"))
  toggle.innerHTML = CHEVRON
  const contentDOM = document.createElement("div")
  contentDOM.className = "zr-details-body"
  dom.append(toggle, contentDOM)
  const draw = (folded: boolean) => {
    if (folded) dom.setAttribute("data-folded", "")
    else dom.removeAttribute("data-folded")
    toggle.setAttribute("aria-expanded", String(!folded))
  }
  const id = () => String(current.attrs.id ?? "")
  const sync = () => {
    if (current.attrs.id) dom.setAttribute("data-bid", String(current.attrs.id))
    draw(id() !== "" && isFolded(artifactId, id()))
  }
  sync()
  toggle.addEventListener("mousedown", (event) => event.preventDefault())
  toggle.addEventListener("click", () => id() && draw(setFolded(artifactId, id(), !dom.hasAttribute("data-folded"))))
  return {
    dom,
    contentDOM,
    update: (next) => {
      if (next.type !== current.type) return false
      current = next
      sync()
      return true
    }
  }
}
