import { buttonStyles } from "./button.tsx"
import { cx } from "../cx.ts"
import type { KeyboardEvent, ReactNode } from "react"
import { Button, GridList, GridListItem, useDragAndDrop } from "react-aria-components"
import { Grip } from "@zorel/icons"

export interface SortableListProps<T> {
  label: string
  items: readonly T[]
  /** A stable key per item (it outlives the item's place). */
  getKey: (item: T) => string
  /** The row's content, after the grip and the number. */
  children: (item: T, index: number) => ReactNode
  /** The accessible name of an item's grip ("Move Ana"). */
  gripLabel: (item: T, index: number) => string
  /** The keys in their new order. */
  onReorder: (keys: string[]) => void
  className?: string
}

/** Where the keys end up when `moved` are dropped before or after `target`: the order the list takes. */
export function reorderKeys(order: readonly string[], moved: readonly string[], target: string, position: "before" | "after"): string[] {
  const rest = order.filter((k) => !moved.includes(k))
  const at = rest.indexOf(target)
  if (at < 0) return [...order]
  const inOrder = order.filter((k) => moved.includes(k))
  rest.splice(position === "before" ? at : at + 1, 0, ...inOrder)
  return rest
}

/** A list the person puts in order: drag a row's grip (pointer, touch or keyboard: Enter on the grip, arrows, Enter), or
 *  Alt + ↑/↓ on the row. */
export function SortableList<T>({ label, items, getKey, children, gripLabel, onReorder, className }: SortableListProps<T>) {
  const order = items.map(getKey)
  const { dragAndDropHooks } = useDragAndDrop({
    getItems: (keys) => [...keys].map((key) => ({ "text/plain": String(key) })),
    onReorder: (event) => onReorder(reorderKeys(order, [...event.keys].map(String), String(event.target.key), event.target.dropPosition === "before" ? "before" : "after"))
  })
  const nudge = (index: number, by: -1 | 1) => {
    const to = index + by
    if (to < 0 || to >= order.length) return
    const next = [...order]
    const [key] = next.splice(index, 1)
    next.splice(to, 0, key as string)
    onReorder(next)
  }
  // Alt + ↑/↓ on a row: the row is found from the event's target (React Aria puts data-key on each item).
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return
    const key = (event.target as HTMLElement).closest("[data-key]")?.getAttribute("data-key")
    const index = key === null || key === undefined ? -1 : order.indexOf(key)
    if (index < 0) return
    event.preventDefault()
    nudge(index, event.key === "ArrowUp" ? -1 : 1)
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only catches Alt+arrow key presses bubbling from the list's rows, which are the interactive items
    <div onKeyDown={onKeyDown}>
    <GridList aria-label={label} items={items.map((item, index) => ({ id: getKey(item), item, index }))} dragAndDropHooks={dragAndDropHooks} className={cx("zr-sort flex flex-col gap-1 outline-none", className)} selectionMode="none">
      {({ id, item, index }) => (
        <GridListItem
          id={id}
          textValue={gripLabel(item, index)}
          className="zr-sort-item flex items-center gap-2 rounded-item p-1 outline-none data-[dragging]:opacity-50 data-[drop-target]:ring-2 data-[drop-target]:ring-accent"
        >
          <Button slot="drag" aria-label={gripLabel(item, index)} className={cx(buttonStyles({ variant: "ghost", size: "sm" }), "zr-icon-button zr-grip size-(--control-h-sm) cursor-grab p-0")}><Grip size={16} aria-hidden /></Button>
          <span className="zr-sort-num w-5 text-right text-small text-fg-muted" aria-hidden>{index + 1}</span>
          <div className="zr-sort-body flex min-w-0 flex-1 items-center gap-2">{children(item, index)}</div>
        </GridListItem>
      )}
    </GridList>
    </div>
  )
}
