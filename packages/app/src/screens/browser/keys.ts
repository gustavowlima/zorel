// A key as the engine's browser (Playwright) names it (apps/desktop/src/screens/browser.rs › key_frame): printable text
// without modifiers goes as text; anything else as "Control+A", "Enter", "Shift+Tab".
type KeyFrame = { t: "text"; text: string } | { t: "key"; key: string }
interface KeyLike {
  key: string
  ctrlKey: boolean
  altKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

const NAMED: Record<string, string> = {
  Enter: "Enter",
  Backspace: "Backspace",
  Tab: "Tab",
  Escape: "Escape",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Delete: "Delete",
  " ": "Space"
}

export function keyFrame(e: KeyLike): KeyFrame | null {
  const printable = [...e.key].length === 1 && e.key !== " "
  if (printable && !e.ctrlKey && !e.metaKey && !e.altKey) return { t: "text", text: e.key }
  const name = NAMED[e.key] ?? (printable ? e.key.toUpperCase() : /^F\d{1,2}$/.test(e.key) ? e.key : undefined)
  if (!name) return null
  const mods = [e.ctrlKey && "Control", e.altKey && "Alt", e.metaKey && "Meta", e.shiftKey && name.length > 1 && "Shift"].filter((m): m is string => m !== false)
  const key = [...mods, name].join("+")
  return key.length <= 40 ? { t: "key", key } : null
}

/** The i18n key for what an agent's browser tool is doing. */
const DOING: Record<string, string> = {
  browser_navigate: "browser.doing.navigate",
  browser_snapshot: "browser.doing.read",
  browser_click: "browser.doing.click",
  browser_type: "browser.doing.type",
  browser_press: "browser.doing.press",
  browser_hover: "browser.doing.hover",
  browser_select: "browser.doing.select",
  browser_scroll: "browser.doing.scroll",
  browser_wait: "browser.doing.wait",
  browser_tabs: "browser.doing.tabs",
  browser_back: "browser.doing.back",
  browser_upload: "browser.doing.upload",
  browser_dialog: "browser.doing.dialog"
}
export const doingKey = (tool: string) => DOING[tool] ?? "browser.doing.steps"

export const isYours = (owner: string) => owner === "you" || owner.startsWith("you--")
export const agentOf = (owner: string) => owner.split("--")[0] ?? owner
