// Drag to reorder rows within a group: the row picked up follows the pointer, the others make room, an outline marks the
// place it will take, and on letting go it slides there. Escape puts it back. Alt and an arrow move a row one step. The order dropped is
// held for a few seconds, until the engine's lists catch up.
//
// Pointer events and not the browser's own drag: that one shows a frozen picture of the row and gives no say in how it moves.
import { animates } from "@zorel/ui"
import { type PointerEvent as ReactPointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { applyPreview, dropAt, type Preview, sameSet, stepPreview } from "./order"

const HOLD_MS = 4000
/** How far the pointer goes before a press is a drag. */
const START_PX = 4
/** Near an edge of the list, it scrolls by itself. */
const EDGE_PX = 28
const SLIDE = { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" }

/** The place the row would take, in the list's own pixels. */
export interface Slot { top: number; left: number; width: number; height: number }

const scrollerOf = (el: HTMLElement) => el.closest<HTMLElement>("[data-reorder-scroll]")
/** What moves with a row: itself, or its project with the chats open under it. */
const blockOf = (row: HTMLElement, group: string) => row.closest<HTMLElement>(`[data-reorder-block="${CSS.escape(group)}"]`) ?? row
const blocksOf = (scroller: HTMLElement, group: string) =>
  [...scroller.querySelectorAll<HTMLElement>(`[data-reorder="${CSS.escape(group)}"]`)].map((row) => ({ id: row.dataset.reorderId ?? "", row, el: blockOf(row, group) }))

export function useReorder(onCommit: (group: string, ids: string[]) => void) {
  const [dragging, setDragging] = useState<string>()
  const [slot, setSlot] = useState<Slot>()
  const [held, setHeld] = useState<Record<string, { ids: string[]; at: number }>>({})
  const [, tick] = useState(0)
  // Each group's order as last drawn.
  const shown = useRef<Record<string, string[]>>({})
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])

  useEffect(() => {
    const live = Object.values(held).map((h) => h.at + HOLD_MS - Date.now()).filter((ms) => ms > 0)
    if (live.length === 0) return
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(...live) + 50)
    return () => clearTimeout(timer)
  }, [held])

  // Where the blocks were just before the order changed: once it is drawn, each slides from there.
  const before = useRef<Map<HTMLElement, number> | undefined>(undefined)
  const remember = (scroller: HTMLElement | null, group: string) => {
    before.current = scroller && animates() ? new Map(blocksOf(scroller, group).map(({ el }) => [el, el.getBoundingClientRect().top])) : undefined
  }
  useLayoutEffect(() => {
    const from = before.current
    before.current = undefined
    for (const [el, top] of from ?? []) {
      const by = top - el.getBoundingClientRect().top
      if (by && el.isConnected) el.animate?.([{ transform: `translateY(${by}px)` }, { transform: "none" }], SLIDE)
    }
  })

  /** The order `group` shows now: what was just dropped, until the engine has it. */
  const display = (group: string, natural: readonly string[]): string[] => {
    const hold = held[group]
    const order = hold && Date.now() - hold.at < HOLD_MS && sameSet(hold.ids, natural) ? hold.ids : [...natural]
    shown.current[group] = order
    return order
  }

  const commit = useCallback(
    (next: Preview | undefined) => {
      if (!next) return
      const ids = applyPreview(next, next.group, shown.current[next.group] ?? [])
      setHeld((h) => ({ ...h, [next.group]: { ids, at: Date.now() } }))
      onCommit(next.group, ids)
    },
    [onCommit]
  )

  const onPointerDown = (group: string, id: string) => (down: ReactPointerEvent<HTMLElement>) => {
    // A finger scrolls the list; a button inside the row is pressed.
    if (down.button !== 0 || down.pointerType === "touch" || (down.target as HTMLElement).closest("button")) return
    const row = down.currentTarget
    const scroller = scrollerOf(row)
    if (!scroller) return
    stop.current?.()
    const startY = down.clientY
    const startScroll = scroller.scrollTop
    let pointerY = startY
    let target: Preview | undefined
    let frame = 0
    // Every block's place as the list lies still, read once when the drag starts: moving them aside doesn't change it.
    let blocks: { id: string; el: HTMLElement; top: number; bottom: number }[] = []
    let from = -1
    let middle = 0
    let base = { left: 0, width: 0 }

    const lift = () => {
      const list = scroller.getBoundingClientRect()
      const placed = (el: HTMLElement) => {
        const box = el.getBoundingClientRect()
        return { left: box.left - list.left, width: box.width, top: box.top - list.top + startScroll, bottom: box.bottom - list.top + startScroll }
      }
      blocks = blocksOf(scroller, group).map(({ id: of, el }) => ({ id: of, el, ...placed(el) }))
      from = blocks.findIndex((b) => b.id === id)
      const own = placed(row)
      middle = (own.top + own.bottom) / 2
      base = { left: own.left, width: own.width }
      if (animates()) for (const [i, b] of blocks.entries()) if (i !== from) b.el.style.transition = `transform ${SLIDE.duration}ms ${SLIDE.easing}`
    }
    const follow = () => {
      const held = blocks[from]
      if (!held) return
      const by = pointerY - startY + scroller.scrollTop - startScroll
      const others = blocks.filter((b) => b !== held)
      const at = dropAt(others, middle + by)
      const height = held.bottom - held.top
      const room = height + (blocks[1] ? blocks[1].top - blocks[0]!.bottom : 0)
      held.el.style.transform = `translateY(${by}px)`
      for (const [i, b] of others.entries()) b.el.style.transform = i >= at && i < from ? `translateY(${room}px)` : i < at && i >= from ? `translateY(${-room}px)` : ""
      const [above, below] = [others[at - 1], others[at]]
      target = at === from ? undefined : above ? { group, dragged: id, target: above.id, after: true } : below && { group, dragged: id, target: below.id, after: false }
      setSlot({ ...base, height, top: at === from ? held.top : at < from ? others[at]!.top : others[at - 1]!.bottom - height })
    }
    // Held near an edge, the list goes on scrolling under the still pointer.
    const scroll = () => {
      const box = scroller.getBoundingClientRect()
      const by = pointerY < box.top + EDGE_PX ? pointerY - box.top - EDGE_PX : pointerY > box.bottom - EDGE_PX ? pointerY - box.bottom + EDGE_PX : 0
      const was = scroller.scrollTop
      if (by) scroller.scrollTop += Math.max(-12, Math.min(12, by / 3))
      if (scroller.scrollTop !== was) follow()
      frame = requestAnimationFrame(scroll)
    }
    const move = (e: PointerEvent) => {
      pointerY = e.clientY
      if (from < 0) {
        if (Math.abs(pointerY - startY) < START_PX) return
        lift()
        row.setPointerCapture?.(e.pointerId)
        setDragging(id)
        frame = requestAnimationFrame(scroll)
      }
      follow()
    }
    const end = (drop: boolean) => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      window.removeEventListener("pointercancel", cancel)
      window.removeEventListener("keydown", key, true)
      cancelAnimationFrame(frame)
      stop.current = undefined
      if (from < 0) return
      remember(scroller, group) // where each is now, before it goes back to the list
      for (const { el } of blocks) el.style.transform = el.style.transition = ""
      setDragging(undefined)
      setSlot(undefined)
      if (drop) commit(target)
    }
    const up = () => {
      // The press that ends a drag is not a click on the row.
      if (from >= 0) {
        const swallow = (e: MouseEvent) => (e.stopPropagation(), e.preventDefault())
        window.addEventListener("click", swallow, { capture: true, once: true })
        setTimeout(() => window.removeEventListener("click", swallow, true))
      }
      end(true)
    }
    const cancel = () => end(false)
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || from < 0) return
      e.stopPropagation()
      end(false)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    window.addEventListener("pointercancel", cancel)
    window.addEventListener("keydown", key, true)
    stop.current = cancel
  }

  /** Spread on a row of `group`; the list they are in has `data-reorder-scroll`. */
  const dragProps = (group: string, id: string) => ({ "data-reorder": group, "data-reorder-id": id, "data-lifted": dragging === id || undefined, onPointerDown: onPointerDown(group, id) })

  /** Alt and an arrow: the row steps past its neighbour. */
  const step = (group: string, id: string, down: boolean) => {
    const next = stepPreview(group, shown.current[group] ?? [], id, down)
    if (next) remember(document.querySelector<HTMLElement>("[data-reorder-scroll]"), group)
    commit(next)
  }

  return { display, dragProps, step, slot }
}
