// A tree of rows with one Tab stop (the GPUI ui/nav.rs NavTree): arrows, Home and End move focus along the rows, Right
// and Left open and close a folder (or step into and out of it), typing jumps to the label that starts with it, Alt and
// an arrow reorder, the Menu key and Shift+F10 open the row's menu. Rows are `role="treeitem"` with `data-nav`.
import { type KeyboardEvent, useCallback, useRef, useState } from "react"

export interface TreeItem {
  id: string
  label: string
  /** The folder this row hangs under. */
  parent?: string
  /** A folder: whether its rows show. */
  folder?: { open: boolean }
  /** The reorder group the row belongs to (Alt and an arrow). */
  group?: string
}

interface NavTreeOptions {
  items: readonly TreeItem[]
  /** The row that is "here" (the open place or chat): the Tab stop when focus has not been in the tree yet. */
  current?: string
  onFold?: (id: string, open: boolean) => void
  /** Alt and an arrow: `down` false moves it up. */
  onReorder?: (id: string, down: boolean) => void
  onMenu?: (id: string) => void
}

/** The Tab stop: where focus last was, else the open row, else the first. */
export const resolveStop = (ids: readonly string[], cursor: string | undefined, current: string | undefined): string | undefined =>
  [cursor, current].find((id) => id !== undefined && ids.includes(id)) ?? ids[0]

const TYPE_AHEAD_MS = 700

export function useNavTree({ items, current, onFold, onReorder, onMenu }: NavTreeOptions) {
  const [cursor, setCursor] = useState<string>()
  const root = useRef<HTMLElement | null>(null)
  const typed = useRef({ text: "", at: 0 })
  const stop = resolveStop(items.map((i) => i.id), cursor, current)

  const focus = useCallback((id: string | undefined) => {
    if (id === undefined) return
    setCursor(id)
    root.current?.querySelector<HTMLElement>(`[data-nav="${CSS.escape(id)}"]`)?.focus()
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const row = (event.target as HTMLElement).closest<HTMLElement>("[data-nav]")
    const id = row?.dataset.nav
    if (!row || id === undefined || (event.target as HTMLElement) !== row) return // a button inside a row keeps its own keys
    const at = items.findIndex((i) => i.id === id)
    const item = items[at]
    if (!item) return
    const handled = (run: () => void) => {
      event.preventDefault()
      run()
    }
    if (event.altKey && (event.key === "ArrowDown" || event.key === "ArrowUp")) return handled(() => onReorder?.(id, event.key === "ArrowDown"))
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) return handled(() => onMenu?.(id))
    switch (event.key) {
      case "ArrowDown":
        return handled(() => focus(items[at + 1]?.id))
      case "ArrowUp":
        return handled(() => focus(items[at - 1]?.id))
      case "Home":
        return handled(() => focus(items[0]?.id))
      case "End":
        return handled(() => focus(items[items.length - 1]?.id))
      case "ArrowRight":
        if (!item.folder) return
        return handled(() => (item.folder?.open ? focus(items.find((i) => i.parent === id)?.id) : onFold?.(id, true)))
      case "ArrowLeft":
        return handled(() => (item.folder?.open ? onFold?.(id, false) : item.parent ? focus(item.parent) : undefined))
      case "Enter":
      case " ":
        return handled(() => row.click())
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now()
      const text = (now - typed.current.at < TYPE_AHEAD_MS ? typed.current.text : "") + event.key.toLowerCase()
      typed.current = { text, at: now }
      // The same letter again moves on to the next label that starts with it; more letters narrow the match.
      const order = [...items.slice(at + 1), ...items.slice(0, at + 1)]
      const found = order.find((i) => i.label.toLowerCase().startsWith(text)) 
      if (found) handled(() => focus(found.id))
    }
  }

  return {
    stop,
    /** Spread on the container (`role="tree"`). */
    tree: {
      role: "tree" as const,
      ref: (el: HTMLElement | null) => {
        root.current = el
      },
      onKeyDown
    },
    /** Spread on each row. */
    row: (id: string) => ({
      role: "treeitem" as const,
      "data-nav": id,
      tabIndex: id === stop ? 0 : -1,
      onFocus: (event: React.FocusEvent<HTMLElement>) => {
        if (event.target === event.currentTarget) setCursor(id)
      }
    })
  }
}
