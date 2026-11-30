// Drag to reorder rows within a group, live (GPUI sidebar/reorder.rs): dragging over a row moves the dragged row there,
// dropping keeps that order and hands it to `onCommit`; Alt and an arrow do the same one step at a time. The order
// dropped is held for a few seconds, until the engine's lists catch up.
import { type DragEvent, useCallback, useEffect, useRef, useState } from "react"
import { applyPreview, crosses, type Preview, sameSet, stepPreview } from "./order"

const HOLD_MS = 4000

export function useReorder(onCommit: (group: string, ids: string[]) => void) {
  const [preview, setPreview] = useState<Preview>()
  const [held, setHeld] = useState<Record<string, { ids: string[]; at: number }>>({})
  const [, tick] = useState(0)
  // Each group's order as last drawn: where a dragged row is now (for the direction of travel).
  const shown = useRef<Record<string, string[]>>({})
  const dragging = useRef<{ group: string; id: string } | undefined>(undefined)

  useEffect(() => {
    const live = Object.values(held).map((h) => h.at + HOLD_MS - Date.now()).filter((ms) => ms > 0)
    if (live.length === 0) return
    const timer = setTimeout(() => tick((n) => n + 1), Math.max(...live) + 50)
    return () => clearTimeout(timer)
  }, [held])

  /** The order `group` shows now: what was just dropped (until the engine has it), then the live drag. */
  const display = (group: string, natural: readonly string[]): string[] => {
    const hold = held[group]
    const base = hold && Date.now() - hold.at < HOLD_MS && sameSet(hold.ids, natural) ? hold.ids : [...natural]
    const order = applyPreview(preview, group, base)
    shown.current[group] = order
    return order
  }

  const commit = useCallback(
    (next: Preview | undefined) => {
      setPreview(undefined)
      if (!next) return
      const ids = applyPreview(next, next.group, shown.current[next.group] ?? [])
      setHeld((h) => ({ ...h, [next.group]: { ids, at: Date.now() } }))
      onCommit(next.group, ids)
    },
    [onCommit]
  )

  /** Spread on a draggable row of `group`. */
  const dragProps = (group: string, id: string) => ({
    draggable: true,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      dragging.current = { group, id }
      event.dataTransfer.effectAllowed = "move"
      event.dataTransfer.setData("text/plain", id)
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      const drag = dragging.current
      if (!drag || drag.group !== group || drag.id === id) return
      event.preventDefault()
      const box = event.currentTarget.getBoundingClientRect()
      const after = event.clientY > box.top + box.height / 2
      if (!crosses(shown.current[group] ?? [], drag.id, id, after)) return
      setPreview((p) => (p && p.dragged === drag.id && p.target === id && p.after === after ? p : { group, dragged: drag.id, target: id, after }))
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (dragging.current?.group !== group) return
      event.preventDefault()
      commit(preview)
      dragging.current = undefined
    },
    onDragEnd: () => {
      // A drag let go outside any row: everything goes back.
      dragging.current = undefined
      setPreview(undefined)
    }
  })

  /** Alt and an arrow: the row steps past its neighbour. */
  const step = (group: string, id: string, down: boolean) => commit(stepPreview(group, shown.current[group] ?? [], id, down))

  return { preview, display, dragProps, step, dragging: preview?.dragged }
}
