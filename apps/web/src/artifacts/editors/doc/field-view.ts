// Live fields (`{{updatedAt}}` in the saved Markdown): the editor draws each one from the artifact's facts and redraws all of
// them when the facts change, so the text is never stored. Without a value it shows a dash.
import type { FieldKind } from "@zorel/doc-core"
import { fieldText } from "../../shell/field-text"
import type { ArtifactFacts } from "../../shell/types"

/** The facts the fields read, and the views to redraw when they change. */
export interface FieldStore {
  facts: ArtifactFacts
  readonly views: Set<() => void>
}
export const newFieldStore = (): FieldStore => ({ facts: {}, views: new Set() })
export const setFacts = (store: FieldStore, facts: ArtifactFacts) => {
  store.facts = facts
  for (const redraw of store.views) redraw()
}

export const fieldNodeView = (store: FieldStore) => ({ node }: { node: { attrs: Record<string, unknown> } }) => {
  const dom = document.createElement("span")
  dom.className = "zr-field"
  dom.contentEditable = "false"
  const kind = String(node.attrs.kind) as FieldKind
  const redraw = () => {
    dom.textContent = fieldText(kind, store.facts) ?? "–"
  }
  redraw()
  store.views.add(redraw)
  return { dom, destroy: () => void store.views.delete(redraw) }
}
