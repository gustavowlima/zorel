// The floating dock: a solid card of tools at the bottom centre of an editor, built by composition.
//
//   <Dock label="Tools" compactBelow={640}>
//     <Dock.Group id="text" foldRank={2}>                 // a group; foldRank: folds into "…" when too wide (lowest first)
//       <Dock.Button id="bold" icon={Bold} label="Bold" shortcut="⌘B" pressed onPress={…} />
//       <Dock.Menu label="Align" icon={AlignLeft} rows={[…]} />   // rows, or panel={(close) => …}
//     </Dock.Group>
//     <Dock.Group id="custom"><MyOwnSelect /></Dock.Group>        // plain children are fine; no foldRank = never folds
//     <Dock.Overflow label="More" rows={[…]} />                   // the "…" menu: folded groups' rows first, then these
//     <Dock.Trailing><AskAgentButton … /></Dock.Trailing>        // after the last separator
//   </Dock>
//
// The root reads its direct children: groups, an optional overflow and trailing, drawn in order with separators between them.
// A folding group becomes rows from its Button and Menu children (other children add none). Below
// `compactBelow` (the slot's width, not the window's) the tools show their icons only. The parent must be positioned (the dock
// sits at its bottom, over the content); `mode="sticky"` is for a scroller.
import { ToolButton, ToolSeparator, Toolbar } from "@zorel/ui"
import { ChevronLeft, ChevronRight, More, type ZIcon } from "@zorel/icons"
import { Children, Fragment, isValidElement, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from "react"
import { DockMenu, type DockMenuProps } from "./dock-menu"
import { buttonRow, foldable, menuRows, split, type FoldGroup } from "./dock-overflow"
import type { DockRow } from "./dock-types"
import "./dock.css"

export interface DockButtonProps {
  /** Identifies the tool in the "…" menu when its group folds. */
  readonly id: string
  readonly icon?: ZIcon
  /** Names the tool (accessible name and tooltip). */
  readonly label: string
  /** Text beside the icon (a zoom value, the ask button). */
  readonly text?: string
  readonly shortcut?: string
  readonly pressed?: boolean
  readonly disabled?: boolean
  /** Keep the text when the dock is icon-only. */
  readonly keepText?: boolean
  readonly onPress: () => void
}

function DockButton({ icon, label, text, shortcut, pressed, disabled, keepText, onPress }: DockButtonProps) {
  return <ToolButton label={label} {...(icon ? { icon } : {})} {...(text ? { text } : {})} {...(shortcut ? { shortcut } : {})} {...(pressed !== undefined ? { pressed } : {})} {...(keepText ? { className: "fdock-keep" } : {})} disabled={disabled === true} onPress={onPress} />
}

export interface DockGroupProps {
  readonly id: string
  /** When the dock does not fit, the group moves into the "…" menu, the lowest rank first. Absent: never. */
  readonly foldRank?: number
  readonly children: ReactNode
}
function DockGroup({ children }: DockGroupProps) {
  return <>{children}</>
}

export interface DockOverflowProps {
  /** Names the "…" button. */
  readonly label: string
  /** Rows always in the menu (folded groups add theirs first). */
  readonly rows?: readonly DockRow[]
}
/** Declarative only: the root draws the "…" menu from these props. */
function DockOverflow(_: DockOverflowProps) {
  return null
}

function DockTrailing({ children }: { children: ReactNode }) {
  return <>{children}</>
}

type ElementOf<P> = ReactElement<P>
const is = <P,>(node: ReactNode, type: unknown): node is ElementOf<P> => isValidElement(node) && node.type === type

/** The rows a group turns into when it folds. */
function rowsOfGroup(props: DockGroupProps): readonly DockRow[] {
  return Children.toArray(props.children).flatMap((child): DockRow[] => {
    if (is<DockButtonProps>(child, DockButton)) return [buttonRow(child.props)]
    if (is<DockMenuProps>(child, DockMenu)) return menuRows(child.props.label, child.props.rows)
    return []
  })
}

export interface DockProps {
  /** Names the toolbar for assistive tech. */
  readonly label: string
  /** Icon-only under this width (px); the container's, not the window's. */
  readonly compactBelow?: number
  readonly mode?: "absolute" | "sticky"
  /** Where the card sits along the bottom edge: the centre (the tools) or the end corner (a view control such as zoom). */
  readonly place?: "center" | "end"
  readonly children: ReactNode
}

export function Dock({ label, compactBelow = 640, mode = "absolute", place = "center", children }: DockProps) {
  const slot = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [folded, setFolded] = useState(0)
  const parts = Children.toArray(children)
  const groups: FoldGroup[] = parts.filter((part): part is ElementOf<DockGroupProps> => is<DockGroupProps>(part, DockGroup)).map((part) => ({ id: part.props.id, ...(part.props.foldRank !== undefined ? { foldRank: part.props.foldRank } : {}), rows: rowsOfGroup(part.props) }))
  const overflow = parts.find((part): part is ElementOf<DockOverflowProps> => is<DockOverflowProps>(part, DockOverflow))
  const { gone, rows } = split(groups, folded, overflow?.props.rows)
  const canFold = foldable(groups)

  useLayoutEffect(() => {
    const el = slot.current
    if (!el) return
    const measure = () => {
      setWidth(el.clientWidth)
      setFolded(0) // a new width starts again from everything shown
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  // Too wide for the slot: fold one more group (lowest rank first) and measure again, before the first paint.
  useLayoutEffect(() => {
    const bar = slot.current?.querySelector<HTMLElement>(".zr-toolbar")
    if (bar && bar.scrollWidth > bar.clientWidth + 1 && folded < canFold) setFolded(folded + 1)
  })

  const drawn = parts.flatMap((part): ReactNode[] => {
    if (is<DockGroupProps>(part, DockGroup)) return gone.has(part.props.id) ? [] : [part]
    if (is<DockOverflowProps>(part, DockOverflow)) return rows.length ? [<DockMenu key={part.key} bare icon={More} label={part.props.label} rows={rows} />] : []
    return [part]
  })
  // `fdock-slot` is a hook of the board editor's css; the slot spans the editor and lets pointers through, the card is solid.
  return (
    <div ref={slot} className="fdock-slot pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-3 data-[place=end]:justify-end data-[place=end]:px-4 data-[mode=sticky]:sticky data-[mode=sticky]:bottom-4 data-[mode=sticky]:h-0 data-[mode=sticky]:items-end data-[mode=sticky]:p-0" data-mode={mode} data-place={place}>
      <DockCard label={label} compact={width > 0 && width < compactBelow}>{drawn}</DockCard>
    </div>
  )
}

/** The dock's solid card: its parts with a separator between them. Pressing it must not steal the editor's focus (the selection stays), except in a text field.
 * When every foldable group is already in the "…" and the bar is still wider than the card, it scrolls sideways, with an arrow at each end that has more behind it. */
export function DockCard({ label, compact = false, className, children }: { label: string; compact?: boolean; className?: string; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ left: false, right: false })
  useLayoutEffect(() => {
    const bar = card.current?.querySelector<HTMLElement>(".zr-toolbar")
    if (!bar) return
    const look = () => {
      const next = { left: bar.scrollLeft > 1, right: bar.scrollLeft + bar.clientWidth < bar.scrollWidth - 1 }
      setMore((was) => (was.left === next.left && was.right === next.right ? was : next))
    }
    look()
    bar.addEventListener("scroll", look, { passive: true })
    const watch = new ResizeObserver(look)
    watch.observe(bar)
    return () => { bar.removeEventListener("scroll", look); watch.disconnect() }
  })
  const slide = (dir: -1 | 1) => card.current?.querySelector<HTMLElement>(".zr-toolbar")?.scrollBy({ left: dir * 160, behavior: "smooth" })
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the handler only keeps focus in the editor (preventDefault); the toolbar inside is the interactive part.
    <div ref={card} className={className ? `fdock ${className}` : "fdock"} data-compact={compact ? "" : undefined} onMouseDown={(event) => event.target instanceof HTMLElement && !event.target.closest("input") && event.preventDefault()}>
      {more.left && <button type="button" className="zr-tool fdock-arrow" tabIndex={-1} aria-hidden onClick={() => slide(-1)}><ChevronLeft size={16} /></button>}
      <Toolbar label={label}>
        {Children.toArray(children).map((part, i) => (
          <Fragment key={isValidElement(part) ? (part.key ?? i) : i}>
            {i > 0 && <ToolSeparator />}
            {part}
          </Fragment>
        ))}
      </Toolbar>
      {more.right && <button type="button" className="zr-tool fdock-arrow" tabIndex={-1} aria-hidden onClick={() => slide(1)}><ChevronRight size={16} /></button>}
    </div>
  )
}

Dock.Group = DockGroup
Dock.Button = DockButton
Dock.Menu = DockMenu
Dock.Overflow = DockOverflow
Dock.Trailing = DockTrailing
