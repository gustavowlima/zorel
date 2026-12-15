// The header row: a type icon and the name of each field (pressing it opens the field's panel, a right-click its menu), a
// handle on its edge to resize it, and a last cell with the "+" that adds a field. Sticky, so it stays while the rows scroll.
import type { Field, Sort } from "@zorel/table-core"
import { ArrowDown, ArrowUp, Plus } from "@zorel/icons"
import { cx } from "@zorel/ui"
import { useRef, type PointerEvent } from "react"
import { clampWidth, iconOf } from "./field-types"
import { GUTTER, HEAD_CELL } from "./grid-styles"
import { m } from "./messages"

interface HeaderProps {
  readonly fields: readonly Field[]
  readonly widths: readonly number[]
  readonly sort: readonly Sort[]
  readonly readOnly: boolean
  readonly template: string
  /** The width a drag is showing (committed on release). */
  onWidth(fieldId: string, px: number | null): void
  onCommitWidth(fieldId: string, px: number): void
  onOpen(field: Field, anchor: HTMLElement): void
  onMenu(at: { x: number; y: number }, field: Field): void
  onAdd(anchor: HTMLElement): void
}

function Resize({ field, width, onWidth, onCommitWidth }: { field: Field; width: number } & Pick<HeaderProps, "onWidth" | "onCommitWidth">) {
  const start = useRef<{ x: number; w: number } | null>(null)
  const widthAt = (e: PointerEvent) => clampWidth(start.current!.w + e.clientX - start.current!.x)
  return (
    // biome-ignore lint/a11y/useSemanticElements: a draggable column splitter, not a thematic break; <hr> cannot take pointer handlers or a resize cursor
    <span
      className="absolute top-0 -right-0.75 bottom-0 z-1 w-1.75 cursor-col-resize touch-none hover:bg-accent-line"
      role="separator"
      aria-orientation="vertical"
      aria-label={m("resizeColumn", { name: field.name })}
      onPointerDown={(e) => {
        e.stopPropagation()
        start.current = { x: e.clientX, w: width }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => start.current && onWidth(field.id, widthAt(e))}
      onPointerUp={(e) => {
        if (!start.current) return
        onCommitWidth(field.id, widthAt(e))
        start.current = null
        onWidth(field.id, null)
      }}
    />
  )
}

export function Header({ fields, widths, sort, readOnly, template, onWidth, onCommitWidth, onOpen, onMenu, onAdd }: HeaderProps) {
  return (
    // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid element keeps focus and points at the active cell with aria-activedescendant
    // biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout
    <div role="row" aria-rowindex={1} className="sticky top-0 z-3 grid h-(--control-h) border-b border-border-strong bg-surface" style={{ gridTemplateColumns: template }}>
      {/* biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid element keeps focus and points at the active cell with aria-activedescendant */}
      {/* biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout */}
      <div role="columnheader" className={cx(HEAD_CELL, GUTTER, "bg-surface")} aria-label="#" />
      {fields.map((field, i) => {
        const Icon = iconOf(field.type)
        const dir = sort.find((s) => s.field === field.id)?.dir
        return (
          // biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid element keeps focus and points at the active cell with aria-activedescendant
          // biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout
          <div key={field.id} role="columnheader" className={HEAD_CELL} aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}>
            <button
              type="button"
              className="flex h-full min-w-0 flex-1 cursor-default items-center gap-2 bg-transparent px-3 text-left text-small font-medium text-fg-muted transition-[background-color,color] duration-(--dur-fast) ease-out outline-none hover:bg-hover hover:text-fg focus-visible:bg-hover focus-visible:text-fg motion-reduce:transition-none"
              aria-label={m("columnHeader", { name: field.name })}
              onClick={(e) => onOpen(field, e.currentTarget)}
              onContextMenu={(e) => {
                e.preventDefault()
                onMenu({ x: e.clientX, y: e.clientY }, field)
              }}
            >
              <Icon size={14} aria-hidden className="flex-none" />
              <span className="min-w-0 truncate">{field.name}</span>
              {dir && (dir === "asc" ? <ArrowUp size={13} aria-hidden className="ml-auto flex-none text-accent-text" /> : <ArrowDown size={13} aria-hidden className="ml-auto flex-none text-accent-text" />)}
            </button>
            {!readOnly && <Resize field={field} width={widths[i]!} onWidth={onWidth} onCommitWidth={onCommitWidth} />}
          </div>
        )
      })}
      {/* biome-ignore lint/a11y/useFocusableInteractive: grid parts are not tab stops; the grid element keeps focus and points at the active cell with aria-activedescendant */}
      {/* biome-ignore lint/a11y/useSemanticElements: ARIA grid on CSS-grid divs with a sticky header and windowed rows; native table elements cannot carry this layout */}
      <div role="columnheader" className={cx(HEAD_CELL, "border-r-0 pl-1.5")} aria-label={m("addField")}>
        {!readOnly && (
          <button type="button" className="inline-flex size-(--control-h-sm) cursor-default items-center justify-center rounded-control-sm bg-transparent p-0 text-fg-muted transition-[background-color] duration-(--dur-fast) ease-out outline-none hover:bg-control hover:text-fg focus-visible:bg-control focus-visible:text-fg motion-reduce:transition-none" aria-label={m("addField")} title={m("addField")} onClick={(e) => onAdd(e.currentTarget)}>
            <Plus size={16} aria-hidden />
          </button>
        )}
      </div>
    </div>
  )
}
