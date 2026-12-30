// The panel of "More", beside the rail: the places kept out of it, those that look after the app last, then "Customize sidebar", which
// turns the panel into the list of every place with a check on the ones that stay in sight.
import { t } from "@zorel/i18n"
import { Sliders } from "@zorel/icons"
import { MenuCheckboxItem, MenuList, MenuRow, MenuSeparator, Popover } from "@zorel/ui"
import { Fragment, type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react"
import { defineMessages } from "../state/messages"
import type { Place } from "./navigation"

const m = defineMessages({
  en: { more: "More", customize: "Customize sidebar" },
  "pt-BR": { more: "Mais", customize: "Personalizar barra lateral" }
})

const ROWS = "[role=menuitem],[role=checkbox]"

interface MorePlacesProps {
  anchor: RefObject<HTMLElement | null>
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Every place, in the sidebar's order, and the ones out of sight. */
  all: readonly Place[]
  more: readonly Place[]
  hidden: readonly string[]
  onGo: (place: Place) => void
  onToggle: (id: string) => void
}

export function MorePlaces({ anchor, open, onOpenChange, ...list }: MorePlacesProps) {
  return (
    <Popover anchor={anchor} isOpen={open} onOpenChange={onOpenChange} label={m("more")} placement="right top" body="menu" className="min-w-52">
      <Rows {...list} onClose={() => onOpenChange(false)} />
    </Popover>
  )
}

/** Mounted with the panel: it always opens on the places. */
function Rows({ all, more, hidden, onGo, onToggle, onClose }: Omit<MorePlacesProps, "anchor" | "open" | "onOpenChange"> & { onClose: () => void }) {
  const [customizing, setCustomizing] = useState(false)
  const list = useRef<HTMLUListElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: customizing is the trigger: the row that had the focus is gone.
  useLayoutEffect(() => list.current?.querySelector<HTMLElement>(ROWS)?.focus(), [customizing])
  const step = (event: KeyboardEvent<HTMLUListElement>) => {
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0
    if (!by) return
    event.preventDefault()
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>(ROWS)]
    rows[(rows.indexOf(document.activeElement as HTMLElement) + by + rows.length) % rows.length]?.focus()
  }
  return (
    <MenuList role="group" label={customizing ? m("customize") : m("more")} listRef={list} onKeyDown={step}>
      {customizing ? (
        all.map((p) => (
          <li key={p.id} role="none">
            <MenuCheckboxItem label={t(p.label)} state={hidden.includes(p.id) ? "off" : "on"} tabIndex={0} className="focus:bg-hover" onPress={() => onToggle(p.id)} />
          </li>
        ))
      ) : (
        <>
          {[more.filter((p) => !p.tool), more.filter((p) => p.tool)].map((places, i) => places.length > 0 && (
            // biome-ignore lint/suspicious/noArrayIndexKey: two groups, always in this order.
            <Fragment key={i}>
              {places.map((p) => <MenuRow key={p.id} label={t(p.label)} icon={p.icon} onPress={() => (onClose(), onGo(p))} />)}
              <MenuSeparator />
            </Fragment>
          ))}
          <MenuRow label={m("customize")} icon={Sliders} onPress={() => setCustomizing(true)} />
        </>
      )}
    </MenuList>
  )
}
