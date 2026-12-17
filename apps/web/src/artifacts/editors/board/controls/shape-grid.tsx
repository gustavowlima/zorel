// The body of the shape panels: a search field over a grid of every kind. Shared by the options bar's picker and the menu a
// connector released on empty canvas opens. Enter picks the first match.
import { SHAPE_KINDS, type ShapeKind } from "@zorel/board-core"
import { ToolButton } from "@zorel/ui"
import { Search } from "@zorel/icons"
import type { MouseEvent } from "react"
import { useState } from "react"
import { m } from "../messages"
import { shapeIcon } from "./shape-icons"

/** The card of the shapes panel (the options bar's picker and the menu a released connector opens). */
export const SHAPES_PANEL = "box-border w-69 p-2"

type Msg = Parameters<typeof m>[0]
const labelOf = (k: ShapeKind): string => m(`opt:shape:${k}` as Msg)

/** A press inside the panel keeps the editor's focus, except on the search field. */
export const keepFocus = (e: MouseEvent): void => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() }

export function ShapeGrid({ current, onPick }: { current?: ShapeKind; onPick(kind: ShapeKind): void }) {
  const [query, setQuery] = useState("")
  const kinds = SHAPE_KINDS.filter((k) => labelOf(k).toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <>
      <label className="mb-2 flex h-(--control-h) items-center gap-2 rounded-item border border-border-strong px-2.5 text-fg-muted focus-within:border-border-field-focus">
        <Search size={16} aria-hidden />
        <input
          className="min-w-0 flex-1 bg-transparent text-fg outline-none [font-family:inherit]"
          // biome-ignore lint/a11y/noAutofocus: the picker opens from the user's own action and its search box is the first thing to use.
          autoFocus
          value={query} placeholder={m("searchShape")} aria-label={m("searchShape")} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && kinds[0]) onPick(kinds[0]) }} />
      </label>
      {/* biome-ignore lint/a11y/useSemanticElements: a styled scrolling grid; a fieldset's default border, padding and min-width would change the layout. */}
      <div className="brd-shapes-grid grid max-h-60 grid-cols-5 gap-0.5 overflow-y-auto" role="group" aria-label={m("shapes")}>
        {kinds.map((k) => <ToolButton key={k} label={labelOf(k)} icon={shapeIcon(k)} pressed={current === k} onPress={() => onPick(k)} />)}
      </div>
      {!kinds.length && <p className="my-2 text-center text-small text-fg-muted">{m("noShapes")}</p>}
    </>
  )
}
