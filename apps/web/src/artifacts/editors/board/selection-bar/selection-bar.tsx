// The bar that floats over the selected element (spec 5.1), built by composition on the dock's pieces (Toolbar, ToolButton,
// DockMenu, the `.fdock` card):
//
//   <SelectionBar anchor={box} stage={size} label="Options">         // placement: above, flips below, clamped in the stage
//     <SelectionBar.Group>…controls…</SelectionBar.Group>             // a group; a hairline between groups
//   </SelectionBar>
//
// `SelectionControls` assembles it for the controller's selection from the BAR_CONTROLS table. It hides while the person drags,
// resizes, pans or types (`ui.interacting` / `ui.editing`) and comes back after; it never shows on a read-only board.
import { type BoardElement, colorsUsed, type Rect } from "@zorel/board-core"
import { ToolSeparator, Toolbar, cx } from "@zorel/ui"
import { Children, Fragment, type ReactNode, useLayoutEffect, useRef, useState } from "react"
import { VIEWS } from "../controls/controls"
import { type ControlHost, commonValue } from "../controls/host"
import type { BoardController, UiState } from "../controller"
import { m } from "../messages"
import { controlsFor, familyOf } from "./controls-for"
import { type Placed, placeBar } from "./position"

/** The card is placed by transform inside the stage (position.ts): hidden until measured and while the selection is off screen; only opacity and translate move. */
const BAR = "absolute top-0 left-0 z-25 max-w-[calc(100%-16px)] translate-y-1.5 opacity-0 invisible pointer-events-auto transition-[opacity,translate] duration-(--dur-fast) ease-out data-[ready]:translate-y-0 data-[ready]:opacity-100 data-[ready]:visible motion-reduce:translate-y-0 motion-reduce:transition-none"

const COMMENT_GROUP: ReturnType<typeof controlsFor> = [["comment"]]

function Group({ children }: { children: ReactNode }) {
  return <>{children}</>
}

export interface SelectionBarProps { anchor: Rect; stage: { w: number; h: number }; label: string; children: ReactNode }

function Bar({ anchor, stage, label, children }: SelectionBarProps) {
  const card = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  // biome-ignore lint/correctness/useExhaustiveDependencies: `children` is not read inside; the card is measured again whenever its contents change.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const measure = () => setSize((s) => (s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight }))
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [children])
  const at: Placed = placeBar(anchor, size, stage)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the handler only keeps focus on the board (preventDefault); the toolbar inside is the interactive part.
    <div ref={card} className={cx("fdock brd-selbar", BAR)} data-side={at.side} data-ready={size.w > 0 && at.visible ? "" : undefined} style={{ transform: `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)` }}
      // Pressing the card must not take focus from the board (the selection stays), except in a text field.
      onMouseDown={(event) => event.target instanceof HTMLElement && !event.target.closest("input") && event.preventDefault()}>
      <Toolbar label={label}>
        {Children.toArray(children).map((part, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the toolbar groups are a positional list with no id of their own.
          <Fragment key={i}>
            {i > 0 && <ToolSeparator />}
            {part}
          </Fragment>
        ))}
      </Toolbar>
    </div>
  )
}

export const SelectionBar = Object.assign(Bar, { Group })

/** The host the bar's controls talk to: the common value of the selection, edits as one undo step. */
export const selectionHost = (c: BoardController, els: readonly BoardElement[]): ControlHost => {
  const type = familyOf(els) === "shape" ? "rect" : els.length === 1 || new Set(els.map((e) => e.type)).size === 1 ? els[0]!.type : "mixed"
  const grouped = els.length > 0 && els.every((e) => e.groupId)
  return {
    type, get used() { return colorsUsed(c.shown) }, // read only when a colour menu opens: not on every bar render
    get: (field) => commonValue(els, field),
    set: (patch) => c.edit(patch),
    toggleAuthor: () => c.toggleAuthor(),
    ...(c.canComment && els.length === 1 ? { comment: () => c.commentOnSelection() } : {}),
    ...(els.every((e) => e.type === "embed") ? { embed: { open: () => c.openSource(), copyLink: () => c.copyEmbedLink(), refresh: () => c.refreshEmbeds(), unlink: () => c.unlinkSelection() } } : {}),
    ...(els.length > 1 ? { arrange: (layout: string) => c.alignSelection(layout), group: { on: grouped, toggle: () => (grouped ? c.ungroupSelection() : c.groupSelection()) } } : {})
  }
}

/** The bar for the controller's selection; nothing when it should not show. */
export function SelectionControls({ controller, ui }: { controller: BoardController; ui: UiState }) {
  if (!ui.box || !(controller.canEdit || controller.canComment) || ui.interacting || ui.editing || ui.tool !== "select") return null
  const els = controller.selectedElements()
  // Someone who may only comment gets the comment button alone; an editor who may comment gets it after the element's own controls.
  const groups = [...(controller.canEdit ? controlsFor(els, controller.shown) : []), ...(controller.canComment && els.length === 1 ? COMMENT_GROUP : [])]
  if (!groups.length) return null
  const host = selectionHost(controller, els)
  return (
    <SelectionBar anchor={ui.box} stage={controller.size} label={m("selectionBar")}>
      {groups.map((ids) => (
        <SelectionBar.Group key={ids.join()}>
          {ids.map((id) => { const View = VIEWS[id]; return <View key={id} host={host} /> })}
        </SelectionBar.Group>
      ))}
    </SelectionBar>
  )
}
