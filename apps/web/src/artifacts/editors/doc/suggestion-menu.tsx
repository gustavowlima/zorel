// What the menus that open while typing share (the "/" commands, the "@" links): the panel at the caret, the rows in groups,
// and one rule: the panel opens once and keeps its size while the query narrows the rows, so nothing jumps under the caret.
import type { SuggestionProps } from "@tiptap/suggestion"
import { FloatingPanel, MenuGroup, MenuList } from "@zorel/ui"
import { type ReactNode, useLayoutEffect, useRef } from "react"

const MAX_HEIGHT = 320

/** The plugin tells every key twice: first "loading" with no items, then the items. Until they come, the last ones stay. */
export const settled = <T,>(next: SuggestionProps<T>, last: SuggestionProps<T> | null): SuggestionProps<T> => (next.loading ? { ...next, items: last?.items ?? [] } : next)

interface Props<T> {
  readonly props: SuggestionProps<T>
  readonly label: string
  readonly width: number
  readonly groupOf: (item: T) => string
  readonly headingOf: (group: string) => string
  /** A row; `at` is its place in the list the keyboard walks. */
  readonly row: (item: T, at: number) => ReactNode
  readonly empty?: ReactNode
}

export function SuggestionMenu<T>({ props, label, width, groupOf, headingOf, row, empty }: Props<T>) {
  const list = useRef<HTMLUListElement>(null)
  useLayoutEffect(() => {
    const panel = list.current?.parentElement
    if (panel?.offsetHeight) panel.style.height = `${panel.offsetHeight}px`
  }, [])
  const rect = props.clientRect?.()
  if (!rect) return null
  const items = props.items.map((item, at) => ({ item, at, group: groupOf(item) }))
  return (
    <FloatingPanel anchor={rect} gap={4} style={{ width, maxHeight: MAX_HEIGHT }} onMouseDown={(event) => event.preventDefault()}>
      <MenuList label={label} role="listbox" listRef={list}>
        {items.length === 0 && empty}
        {[...new Set(items.map((each) => each.group))].map((group) => (
          <MenuGroup key={group} label={headingOf(group)}>{items.filter((each) => each.group === group).map((each) => row(each.item, each.at))}</MenuGroup>
        ))}
      </MenuList>
    </FloatingPanel>
  )
}
