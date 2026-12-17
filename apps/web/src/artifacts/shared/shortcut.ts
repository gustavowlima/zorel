// Shortcut text for menus: "Mod+Shift+8" reads "⌘⇧8" on macOS and "Ctrl+Shift+8" elsewhere.
import { IS_MAC } from "../../platform/is-mac"

const MAC: Readonly<Record<string, string>> = { Mod: "⌘", Shift: "⇧", Alt: "⌥" }
const OTHER: Readonly<Record<string, string>> = { Mod: "Ctrl" }

export const keys = (spec: string, mac: boolean = IS_MAC): string => {
  const parts = spec.split("+").map((part) => (mac ? MAC : OTHER)[part] ?? part)
  return mac ? parts.join("") : parts.join("+")
}
