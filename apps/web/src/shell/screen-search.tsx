// A screen's search: the icon in its top bar (or Mod+F) opens the app's search bar at the top right of the content, as in a
// chat. It sits in the flow (it pushes the list down, never covers a result) and stays in view while the list scrolls.
// Closing it clears what was typed. The screen places `button` in its <TopBar> and `bar` first in its content.
import { Search } from "@zorel/icons"
import { t } from "@zorel/i18n"
import { IconButton, SearchBar, type SearchBarProps, Tooltip } from "@zorel/ui"
import { useState } from "react"
import { useShortcut, useShortcutLabel } from "./shortcuts"

type Field = Omit<SearchBarProps, "onClose" | "closeLabel" | "className">

export function useScreenSearch({ enabled = true, ...field }: Field & { enabled?: boolean }) {
  const [opened, setOpened] = useState(false)
  const open = enabled && (opened || field.value !== "") // a search brought back with the screen shows itself
  useShortcut("find", () => setOpened(true), { enabled })
  const label = `${field.label} (${useShortcutLabel()("find")})`
  const close = () => {
    setOpened(false)
    field.onChange("")
  }
  return {
    close,
    button: enabled && (
      <Tooltip text={label}>
        <IconButton icon={Search} label={field.label} aria-expanded={open} onPress={() => (open ? close() : setOpened(true))} />
      </Tooltip>
    ),
    // --search-top: a container whose own padding already keeps it off the edge sets it to 0.
    bar: open && <SearchBar {...field} closeLabel={t("common.close")} onClose={close} className="sticky top-(--search-top,12px) ml-auto" />
  }
}
