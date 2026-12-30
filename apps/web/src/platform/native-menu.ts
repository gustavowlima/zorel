// The app shows no browser menu (Copy Link with Highlight, Writing Tools, Speech): a right-click opens the app's
// own menu or nothing. The system's menu stays where it is the way to copy and paste: a field, an editor, the terminal
// (its text goes through xterm's hidden field) and text the person selected.
const FIELD = "input, textarea, [contenteditable], .xterm"

function inField(target: EventTarget | undefined) {
  const field = target instanceof Element ? target.closest(FIELD) : null
  return field !== null && field.getAttribute("contenteditable") !== "false"
}

/** The selected text's range, if any text is selected. */
function selected() {
  const selection = getSelection()
  return selection && !selection.isCollapsed && selection.rangeCount > 0 ? selection.getRangeAt(0).cloneRange() : undefined
}

const covers = (range: Range | undefined, { clientX: x, clientY: y }: MouseEvent) =>
  range !== undefined && [...range.getClientRects()].some((box) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom)

const same = (a: Range, b: Range | undefined) =>
  b !== undefined && a.compareBoundaryPoints(Range.START_TO_START, b) === 0 && a.compareBoundaryPoints(Range.END_TO_END, b) === 0

/** `keep`: a selector whose elements keep the system's menu. Call once React listens on `root`: the app's menus answer first, and see an event nobody has prevented yet. */
export function hideNativeMenu(root: HTMLElement, keep?: string) {
  // On macOS a right-click selects the word under the pointer before `contextmenu`: only what was selected at the press is the person's.
  let before: Range | undefined
  const onPress = () => {
    before = selected()
  }
  const onMenu = (event: MouseEvent) => {
    if (inField(event.composedPath()[0]) || covers(before, event)) return
    if (keep && event.target instanceof Element && event.target.closest(keep)) return
    event.preventDefault()
    const now = selected()
    if (!now || same(now, before)) return
    getSelection()?.removeAllRanges()
    if (before) getSelection()?.addRange(before)
  }
  // `body` too, for what is drawn outside the root (dialogs, popovers). Not `window`: a component that stops the event would hide it.
  const places = [root, document.body]
  window.addEventListener("pointerdown", onPress, true)
  for (const place of places) place.addEventListener("contextmenu", onMenu)
  return () => {
    window.removeEventListener("pointerdown", onPress, true)
    for (const place of places) place.removeEventListener("contextmenu", onMenu)
  }
}
