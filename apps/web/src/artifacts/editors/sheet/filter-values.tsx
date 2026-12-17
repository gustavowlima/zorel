// The "Valores" part of the column filter: a tri-state "select all" and one row per distinct value with its count. The list
// is virtualised (only the rows in view exist) so a column of thousands of values stays light; arrows move, Space toggles.
import { MenuCheckboxItem, cx, menuScrollStyles } from "@zorel/ui"
import type { Distinct } from "@zorel/sheet-core"
import { useId, useRef, useState, type KeyboardEvent } from "react"
import { windowOf } from "./layout"
import { m } from "./messages"

/** One row is the kit's menu row (--menu-row-h, 32px) and the list shows six of them. */
const ITEM_H = 32
const LIST_H = 192

const labelOf = (d: Distinct) => (d.key === "" ? m("filterBlanks") : d.label)

export interface ValueListProps {
  /** The values on offer (already narrowed by the search box). */
  readonly values: readonly Distinct[]
  /** Keys that are unchecked (their rows are hidden). */
  readonly hidden: ReadonlySet<string>
  /** Called with the unchecked keys that result from a toggle. */
  onChange(hidden: string[]): void
}

export function ValueList({ values, hidden, onChange }: ValueListProps) {
  const uid = useId()
  const scroller = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const [active, setActive] = useState(0)
  const [focused, setFocused] = useState(false)
  const checked = values.filter((d) => !hidden.has(d.key)).length
  const all = checked === values.length && values.length > 0
  const toggleAll = () => {
    const listed = new Set(values.map((d) => d.key))
    onChange(all ? [...hidden, ...values.map((d) => d.key).filter((k) => !hidden.has(k))] : [...hidden].filter((k) => !listed.has(k)))
  }
  const toggle = (d: Distinct) => onChange(hidden.has(d.key) ? [...hidden].filter((k) => k !== d.key) : [...hidden, d.key])
  const span = windowOf(top, LIST_H, ITEM_H, values.length)
  const move = (to: number) => {
    const next = Math.min(values.length - 1, Math.max(0, to))
    setActive(next)
    const el = scroller.current
    if (el) el.scrollTop = Math.min(Math.max(el.scrollTop, (next + 1) * ITEM_H - LIST_H), next * ITEM_H)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const to: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: values.length - 1, PageDown: active + 6, PageUp: active - 6 }
    const hit = to[e.key]
    if (hit !== undefined) {
      e.preventDefault()
      move(hit)
    } else if ((e.key === " " || e.key === "Enter") && values[active]) {
      e.preventDefault()
      toggle(values[active]!)
    }
  }
  const allState = all ? "on" : checked > 0 ? "mixed" : "off"
  return (
    <>
      <li role="presentation">
        <MenuCheckboxItem label={m("filterSelectAll")} state={allState} tabIndex={0} disabled={values.length === 0} onPress={toggleAll} />
      </li>
      {values.length === 0 ? (
        <li role="presentation" className="px-2 py-3 text-small text-fg-muted">{m("filterNoValues")}</li>
      ) : (
        <li role="presentation">
          <div
            ref={scroller}
            role="listbox"
            aria-label={m("filterValues")}
            aria-multiselectable
            aria-activedescendant={`${uid}-${active}`}
            tabIndex={0}
            className={cx("relative rounded-inset outline-none", menuScrollStyles)}
            style={{ height: Math.min(LIST_H, values.length * ITEM_H) }}
            onScroll={(e) => setTop(e.currentTarget.scrollTop)}
            onKeyDown={onKeyDown}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
          >
            <div className="relative" style={{ height: values.length * ITEM_H }}>
              {values.slice(span.start, span.end).map((d, i) => {
                const at = span.start + i
                return (
                  <MenuCheckboxItem key={d.key} id={`${uid}-${at}`} role="option" label={labelOf(d)} state={hidden.has(d.key) ? "off" : "on"} trailing={d.count} active={focused && at === active} className="absolute inset-x-0" style={{ top: at * ITEM_H }} onPress={() => (setActive(at), toggle(d))} />
                )
              })}
            </div>
          </div>
        </li>
      )}
    </>
  )
}
