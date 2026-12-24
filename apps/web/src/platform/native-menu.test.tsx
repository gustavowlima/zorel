// The browser's right-click menu: gone in the desktop window, kept in fields and on text the person selected.
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { hideNativeMenu } from "./native-menu"

let undo = () => {}
const onMenu = vi.fn()
beforeEach(() => {
  onMenu.mockReset()
  // jsdom has no layout: selected text sits in one box, 0 to 100.
  Range.prototype.getClientRects = () => [new DOMRect(0, 0, 100, 20)] as unknown as DOMRectList
  const { container } = render(
    <>
      <p>Some words here</p>
      <input aria-label="name" />
      <div contentEditable suppressContentEditableWarning data-testid="editor"><b>bold</b><span contentEditable={false}>chip</span></div>
      <button type="button" onContextMenu={(e) => { onMenu(e.defaultPrevented); e.preventDefault() }}>own menu</button>
      <button type="button" onContextMenu={(e) => e.stopPropagation()}>stops it</button>
    </>
  )
  undo = hideNativeMenu(container)
})
afterEach(() => {
  undo()
  getSelection()?.removeAllRanges()
  cleanup()
})

/** Whether the browser's menu would show; `during` is what the engine does between the press and the event. */
const rightClick = (el: Element, at = { clientX: 10, clientY: 10 }, during = () => {}) => {
  fireEvent(el, new MouseEvent("pointerdown", { bubbles: true, button: 2, ...at }))
  during()
  return fireEvent.contextMenu(el, at)
}
const select = (el: Element) => getSelection()!.selectAllChildren(el)

test("nothing shows on plain text, nor where a component stops the event", () => {
  expect(rightClick(screen.getByText("Some words here"))).toBe(false)
  expect(rightClick(screen.getByText("stops it"))).toBe(false)
  expect(rightClick(document.body)).toBe(false)
})

test("fields and editors keep it, but not a fixed piece inside an editor", () => {
  expect(rightClick(screen.getByLabelText("name"))).toBe(true)
  expect(rightClick(screen.getByText("bold"))).toBe(true)
  expect(rightClick(screen.getByText("chip"))).toBe(false)
})

test("selected text keeps it, only under the pointer", () => {
  const text = screen.getByText("Some words here")
  select(text)
  expect(rightClick(text)).toBe(true)
  expect(rightClick(text, { clientX: 10, clientY: 300 })).toBe(false)
  expect(getSelection()!.toString()).toBe("Some words here")
})

test("the word macOS selects by itself on a right-click doesn't count, and is let go", () => {
  const text = screen.getByText("Some words here")
  expect(rightClick(text, undefined, () => select(text))).toBe(false)
  expect(getSelection()!.isCollapsed).toBe(true)
})

test("the app's own menus answer first", () => {
  expect(rightClick(screen.getByText("own menu"))).toBe(false)
  expect(onMenu).toHaveBeenCalledExactlyOnceWith(false)
})
