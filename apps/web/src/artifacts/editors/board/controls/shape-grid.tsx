// The body of the shape panels: every kind in two named groups. Shared by the options bar's picker and the menu a connector
// released on empty canvas opens.
import { SHAPE_KINDS, type ShapeKind } from "@zorel/board-core"
import { ToolButton } from "@zorel/ui"
import type { MouseEvent } from "react"
import { m } from "../messages"
import { shapeIcon } from "./shape-icons"

/** The card of the shapes panel (the options bar's picker and the menu a released connector opens): the sides of the colour panel. */
export const SHAPES_PANEL = "min-w-0 p-3"

type Msg = Parameters<typeof m>[0]
const labelOf = (k: ShapeKind): string => m(`opt:shape:${k}` as Msg)

/** What a flowchart is made of; every other kind is a basic shape. */
const FLOW: ReadonlySet<ShapeKind> = new Set(["parallelogram", "cylinder", "document", "chevron", "speech"])
const GROUPS = [
  { label: "shapesBasic", kinds: SHAPE_KINDS.filter((k) => !FLOW.has(k)) },
  { label: "shapesFlow", kinds: SHAPE_KINDS.filter((k) => FLOW.has(k)) }
] as const

/** A press inside the panel keeps the editor's focus. */
export const keepFocus = (e: MouseEvent): void => e.preventDefault()

export function ShapeGrid({ current, onPick }: { current?: ShapeKind; onPick(kind: ShapeKind): void }) {
  return (
    <div className="flex flex-col gap-2.5">
      {GROUPS.map((group) => (
        // biome-ignore lint/a11y/useSemanticElements: a styled grid; a fieldset's default border, padding and min-width would change the layout.
        <div key={group.label} role="group" aria-label={m(group.label)} className="flex flex-col gap-1.5">
          <span className="text-small text-fg-muted" aria-hidden>{m(group.label)}</span>
          <div className="brd-shapes-grid grid grid-cols-[repeat(5,--spacing(10))] gap-1">
            {group.kinds.map((k) => <ToolButton key={k} label={labelOf(k)} icon={shapeIcon(k)} pressed={current === k} onPress={() => onPick(k)} />)}
          </div>
        </div>
      ))}
    </div>
  )
}
