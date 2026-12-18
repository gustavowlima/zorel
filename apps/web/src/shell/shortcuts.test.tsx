import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useRef } from "react"
import { HotkeyManager, KeyStateTracker } from "@tanstack/react-hotkeys"
import { afterEach, expect, test, vi, type Mock } from "vitest"
import { SHORTCUTS, ShortcutsProvider, useShortcut, useShortcutLabel, type ShortcutId } from "./shortcuts"

const handlers = Object.fromEntries((Object.keys(SHORTCUTS) as ShortcutId[]).map((id) => [id, vi.fn()])) as Record<ShortcutId, Mock<() => void>>

function Harness({ newTaskOn = true }: { newTaskOn?: boolean }) {
  const editor = useRef<HTMLTextAreaElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useShortcut("palette", handlers.palette)
  useShortcut("sidebar", handlers.sidebar)
  useShortcut("home", handlers.home)
  useShortcut("settings", handlers.settings)
  useShortcut("newTask", handlers.newTask, { enabled: newTaskOn })
  useShortcut("chatFind", handlers.chatFind)
  useShortcut("save", handlers.save, { target: editor })
  useShortcut("attach", handlers.attach, { target: editor })
  useShortcut("findInFiles", handlers.findInFiles, { target: panel })
  const keycap = useShortcutLabel()
  return (
    <>
      <input aria-label="field" />
      <div ref={panel} data-testid="panel">
        <textarea ref={editor} aria-label="editor" />
      </div>
      <p data-testid="labels">{(["palette", "settings", "find", "submit", "newTask", "findInFiles"] as const).map(keycap).join(" ")}</p>
    </>
  )
}

const press = (init: KeyboardEventInit, to: EventTarget = document) => {
  const event = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })
  to.dispatchEvent(event)
  return event
}

const mount = (platform: "mac" | "windows", props?: { newTaskOn?: boolean }) =>
  render(<ShortcutsProvider defaultOptions={{ platform }}><Harness {...props} /></ShortcutsProvider>)

afterEach(() => {
  cleanup()
  for (const fn of Object.values(handlers)) fn.mockClear()
  HotkeyManager.resetInstance()
  KeyStateTracker.resetInstance()
})

test.each([
  ["mac", { metaKey: true }, { ctrlKey: true }],
  ["windows", { ctrlKey: true }, { metaKey: true }]
] as const)("%s: Mod+K/B/N/, fire their handler, the other platform's modifier does not", (platform, mod, other) => {
  mount(platform)
  for (const [key, id] of [["k", "palette"], ["b", "sidebar"], ["n", "home"], [",", "settings"]] as const) {
    const event = press({ key, ...mod })
    expect(handlers[id]).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
    press({ key, ...other })
    expect(handlers[id]).toHaveBeenCalledTimes(1)
  }
  expect(handlers.newTask).not.toHaveBeenCalled()
})

test("Shift or Alt with Mod does not fire (modifiers match exactly)", () => {
  mount("mac")
  press({ key: "k", metaKey: true, shiftKey: true })
  press({ key: "k", metaKey: true, altKey: true })
  expect(handlers.palette).not.toHaveBeenCalled()
  press({ key: "k", metaKey: true })
  expect(handlers.palette).toHaveBeenCalledTimes(1)
})

test("fireEvent.keyDown on the document fires too", () => {
  mount("windows")
  fireEvent.keyDown(document, { key: "k", ctrlKey: true })
  expect(handlers.palette).toHaveBeenCalledTimes(1)
})

test("N fires on the page but not while typing in a field, and not when disabled; Mod+K still fires in a field", () => {
  const { rerender } = mount("mac")
  press({ key: "n" })
  expect(handlers.newTask).toHaveBeenCalledTimes(1)
  const field = screen.getByLabelText("field")
  field.focus()
  press({ key: "n" }, field)
  expect(handlers.newTask).toHaveBeenCalledTimes(1)
  press({ key: "k", metaKey: true }, field)
  expect(handlers.palette).toHaveBeenCalledTimes(1)
  field.blur()
  rerender(<ShortcutsProvider defaultOptions={{ platform: "mac" }}><Harness newTaskOn={false} /></ShortcutsProvider>)
  press({ key: "n" })
  expect(handlers.newTask).toHaveBeenCalledTimes(1)
})

test("keycaps come from the same bindings and differ per platform", () => {
  mount("mac")
  expect(screen.getByTestId("labels").textContent).toBe("⌘K ⌘, ⌘F ⌘↵ N ⇧⌘F")
  cleanup()
  mount("windows")
  expect(screen.getByTestId("labels").textContent).toBe("Ctrl+K Ctrl+, Ctrl+F Ctrl+↵ N Ctrl+Shift+F")
})

test.each([
  ["mac", { metaKey: true }, { ctrlKey: true }],
  ["windows", { ctrlKey: true }, { metaKey: true }]
] as const)("%s: the chat's Mod+F, and Mod+U / Mod+S in the editor, fire with the platform's modifier only", (platform, mod, other) => {
  mount(platform)
  const editor = screen.getByLabelText("editor")
  const cases = [["chatFind", "f", document], ["attach", "u", editor], ["save", "s", editor]] as const
  for (const [id, key, to] of cases) {
    const event = press({ key, ...mod }, to)
    expect(handlers[id]).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
    press({ key, ...other }, to)
    press({ key, ...mod, shiftKey: true }, to)
    expect(handlers[id]).toHaveBeenCalledTimes(1)
  }
})

test("Mod+S and Mod+U act only from the editor; Mod+Shift+F only from inside the panel, and Mod+F does not take Mod+Shift+F", () => {
  mount("windows")
  const field = screen.getByLabelText("field")
  const editor = screen.getByLabelText("editor")
  const panel = screen.getByTestId("panel")
  const save = press({ key: "s", ctrlKey: true }, field)
  press({ key: "u", ctrlKey: true }, field)
  press({ key: "s", ctrlKey: true })
  expect(handlers.save).not.toHaveBeenCalled()
  expect(handlers.attach).not.toHaveBeenCalled()
  expect(save.defaultPrevented).toBe(false) // outside the editor the browser keeps its own Mod+S
  press({ key: "F", ctrlKey: true, shiftKey: true }, field)
  expect(handlers.findInFiles).not.toHaveBeenCalled()
  press({ key: "F", ctrlKey: true, shiftKey: true }, editor) // from a field inside the panel, bubbling to it
  press({ key: "F", ctrlKey: true, shiftKey: true }, panel)
  expect(handlers.findInFiles).toHaveBeenCalledTimes(2)
  expect(handlers.chatFind).not.toHaveBeenCalled()
})

test("Mod+F and Mod+S still fire while typing in a field", () => {
  mount("windows")
  const field = screen.getByLabelText("field")
  field.focus()
  press({ key: "f", ctrlKey: true }, field)
  expect(handlers.chatFind).toHaveBeenCalledTimes(1)
  const editor = screen.getByLabelText("editor")
  editor.focus()
  press({ key: "s", ctrlKey: true }, editor)
  expect(handlers.save).toHaveBeenCalledTimes(1)
})
