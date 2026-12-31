// A screen's search: the icon in its top bar (or Mod+F) opens the app's search bar at the top right of the content, as in a
// chat. It floats over the card, so opening it moves nothing, and stays in view while the list scrolls.
// Closing it clears what was typed. The screen places `button` in its <TopBar> and `bar` first in its content.
import { Search } from "@zorel/icons"
import { t } from "@zorel/i18n"
import { IconButton, SearchBar, type SearchBarProps, Tooltip } from "@zorel/ui"
import { useContext, useState } from "react"
import { createPortal } from "react-dom"
import { useShortcut, useShortcutLabel } from "./shortcuts"
import { PageControlsSlot } from "./top-bar"

type Field = Omit<SearchBarProps, "onClose" | "closeLabel" | "className">

export function useScreenSearch({ enabled = true, ...field }: Field & { enabled?: boolean }) {
  const [opened, setOpened] = useState(false)
  const open = enabled && (opened || field.value !== "") // a search brought back with the screen shows itself
  useShortcut("find", () => setOpened(true), { enabled })
  const over = useContext(PageControlsSlot)?.over
  const label = `${field.label} (${useShortcutLabel()("find")})`
  const close = () => {
    setOpened(false)
    field.onChange("")
  }
  const bar = open && <SearchBar {...field} closeLabel={t("common.close")} onClose={close} className="absolute top-3 right-(--page-pad)" />
  return {
    close,
    button: enabled && (
      <Tooltip text={label}>
        <IconButton icon={Search} label={field.label} className="phone:order-first" aria-expanded={open} onPress={() => (open ? close() : setOpened(true))} />
      </Tooltip>
    ),
    bar: over ? createPortal(bar, over) : bar
  }
}
