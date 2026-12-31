import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { createRef, type ReactNode } from "react"
import { afterEach, expect, test, vi } from "vitest"
import { ShortcutsProvider } from "../../../shell/shortcuts"
import { MessageBox, type MessageBoxHandle } from "./message-box"
import { MAX_FILE_BYTES, type MenuOption, type Trigger } from "./rules"

afterEach(cleanup)

const person = (id: string, label: string): MenuOption => ({ id, label, mark: { kind: "face", position: 0 } })
const sources = (trigger: Trigger): MenuOption[] =>
  trigger === "mention" ? [person("atlas", "Atlas"), person("nova", "Nova")] : trigger === "command" ? [{ id: "compact", label: "Summarize", mark: { kind: "icon", icon: "minimize" } }, { id: "review", label: "/review", mark: { kind: "icon", icon: "terminal" } }] : []

const box = () => screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
const type = (text: string) => fireEvent.change(box(), { target: { value: text, selectionStart: text.length } })
const key = (k: string, init: object = {}) => fireEvent.keyDown(box(), { key: k, ...init })

test("Enter sends the trimmed text and clears the box; Shift+Enter does not send", () => {
  const sent = vi.fn()
  render(<MessageBox placeholder="Message" onSubmit={sent} />)
  type("  hello  ")
  key("Enter", { shiftKey: true })
  expect(sent).not.toHaveBeenCalled()
  key("Enter")
  expect(sent).toHaveBeenCalledWith({ text: "hello", files: [] })
  expect(box().value).toBe("")
})

test("on a touch screen Enter breaks the line, and a tap on Send sends without taking the field's focus", () => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)", addEventListener() {}, removeEventListener() {} }))
  try {
    const sent = vi.fn()
    render(<MessageBox placeholder="Message" onSubmit={sent} />)
    type("hello")
    expect(key("Enter")).toBe(true) // left to the field
    expect(sent).not.toHaveBeenCalled()
    const send = screen.getByRole("button", { name: "Send" })
    expect(fireEvent.mouseDown(send)).toBe(false)
    expect(fireEvent.mouseDown(box())).toBe(true)
    fireEvent.click(send)
    expect(sent).toHaveBeenCalledWith({ text: "hello", files: [] })
  } finally {
    vi.unstubAllGlobals()
  }
})

test("an empty box sends nothing and Send is off", () => {
  const sent = vi.fn()
  render(<MessageBox placeholder="Message" onSubmit={sent} />)
  key("Enter")
  expect(sent).not.toHaveBeenCalled()
  expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true)
})

test("files alone still say something, and the send button names the queue while a reply runs", () => {
  const sent = vi.fn()
  render(<MessageBox placeholder="Message" onSubmit={sent} queueing />)
  const file = new File(["x"], "plan.pdf")
  fireEvent.change(screen.getByTestId("composer-file-input"), { target: { files: [file] } })
  expect(screen.getByText("plan.pdf")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Add to the queue" }))
  expect(sent).toHaveBeenCalledWith({ text: "See the attachments.", files: [file] })
})

test("a file over 20 MB is refused by name and a file can be removed", () => {
  render(<MessageBox placeholder="Message" onSubmit={() => {}} />)
  const huge = new File(["x"], "huge.zip")
  Object.defineProperty(huge, "size", { value: MAX_FILE_BYTES + 1 })
  const ok = new File(["x"], "a.txt")
  fireEvent.change(screen.getByTestId("composer-file-input"), { target: { files: [huge, ok] } })
  expect(screen.getByRole("alert").textContent).toBe("huge.zip is over 20 MB.")
  fireEvent.click(screen.getByRole("button", { name: "Remove a.txt" }))
  expect(screen.queryByText("a.txt")).toBeNull()
})

test("pasting files attaches them and leaves the file names out of the text", () => {
  render(<MessageBox placeholder="Message" onSubmit={() => {}} />)
  const file = new File(["x"], "notes.md")
  const paste = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData?: unknown }
  paste.clipboardData = { files: [file], getData: () => "notes.md" }
  fireEvent(box(), paste)
  expect(screen.getByText("notes.md")).toBeTruthy()
  expect(paste.defaultPrevented).toBe(true)
})

test("dropping a file attaches it and the box says so while it is over", () => {
  render(<MessageBox placeholder="Message" onSubmit={() => {}} />)
  const card = screen.getByTestId("composer-box")
  const file = new File(["x"], "d.txt")
  fireEvent.dragEnter(card, { dataTransfer: { types: ["Files"], files: [file] } })
  expect(screen.getByText("Drop files to attach")).toBeTruthy()
  fireEvent.drop(card, { dataTransfer: { types: ["Files"], files: [file] } })
  expect(screen.queryByText("Drop files to attach")).toBeNull()
  expect(screen.getByText("d.txt")).toBeTruthy()
})

test("@ opens the people, the arrows move, Enter picks as a handle and the list closes", () => {
  render(<MessageBox placeholder="Message" onSubmit={() => {}} sources={sources} />)
  type("hi @")
  expect(screen.getAllByRole("option")).toHaveLength(2)
  key("ArrowDown")
  expect(screen.getAllByRole("option")[1]!.getAttribute("aria-selected")).toBe("true")
  key("Enter")
  expect(box().value).toBe("hi @nova ")
  expect(screen.queryByRole("listbox")).toBeNull()
})

test("typing narrows the list; Escape closes it and Enter then sends", () => {
  const sent = vi.fn()
  render(<MessageBox placeholder="Message" onSubmit={sent} sources={sources} />)
  type("@at")
  expect(screen.getAllByRole("option")).toHaveLength(1)
  key("Escape")
  expect(screen.queryByRole("listbox")).toBeNull()
  key("Enter")
  expect(sent).toHaveBeenCalledWith({ text: "@at", files: [] })
})

test("a slash at a line's start opens the commands, one in the middle does not; Zorel's command runs and leaves the text", () => {
  vi.useFakeTimers()
  const run = vi.fn()
  const withRun = (trigger: Trigger) => sources(trigger).map((o) => (o.id === "compact" ? { ...o, run } : o))
  render(<MessageBox placeholder="Message" onSubmit={() => {}} sources={withRun} />)
  type("a /co")
  expect(screen.queryByRole("listbox")).toBeNull()
  type("/co")
  key("Enter")
  vi.runAllTimers()
  expect(run).toHaveBeenCalledOnce()
  expect(box().value).toBe("")
  type("/rev")
  key("Tab")
  expect(box().value).toBe("/review ")
  vi.useRealTimers()
})

test("a reason that blocks sending shows under the box and holds Send and Enter", () => {
  const sent = vi.fn()
  render(<MessageBox placeholder="Message" onSubmit={sent} blocked={() => "Nobody is in this chat"} />)
  type("hi")
  expect(screen.getByText("Nobody is in this chat")).toBeTruthy()
  key("Enter")
  expect(sent).not.toHaveBeenCalled()
})

test("a send handed back returns the text and its reason; append adds a paragraph", () => {
  const ref = createRef<MessageBoxHandle>()
  render(<MessageBox ref={ref} placeholder="Message" onSubmit={() => {}} initialText="one" />)
  act(() => ref.current!.append("two"))
  expect(box().value).toBe("one\n\ntwo")
  act(() => ref.current!.restore({ text: "back", files: [] }, "The message wasn't sent."))
  expect(box().value).toBe("back")
  expect(screen.getByRole("alert").textContent).toBe("The message wasn't sent.")
})

test("handles of the people the chat offers are worn as chips", () => {
  const { container } = render(<MessageBox placeholder="Message" onSubmit={() => {}} sources={sources} initialText="oi @atlas, e @at" />)
  const chips = container.querySelectorAll("[data-chip]")
  expect(chips).toHaveLength(1)
  expect(chips[0]!.textContent).toBe("@atlas")
})

test("a Stop button shows while a reply can be stopped", () => {
  const stop = vi.fn()
  render(<MessageBox placeholder="Message" onSubmit={() => {}} onStop={stop} />)
  fireEvent.click(screen.getByRole("button", { name: "Stop" }))
  expect(stop).toHaveBeenCalled()
})

test("Mod+U in the box opens the file picker; the other platform's modifier and Shift do not", () => {
  render(<ShortcutsProvider defaultOptions={{ platform: "windows" }}><MessageBox placeholder="Message" onSubmit={() => {}} /></ShortcutsProvider>)
  const click = vi.spyOn(screen.getByTestId("composer-file-input"), "click")
  key("u", { metaKey: true })
  key("u", { ctrlKey: true, shiftKey: true })
  expect(click).not.toHaveBeenCalled()
  key("u", { ctrlKey: true })
  expect(click).toHaveBeenCalledTimes(1)
})

test("what is missing takes the tools' place, always in sight", () => {
  const view = (notice: ReactNode) => <MessageBox placeholder="Message" sources={sources} onSubmit={() => {}} tools={<button type="button">Model</button>} notice={notice} />
  const { rerender } = render(view(false))
  expect(screen.getByRole("button", { name: "Model" })).toBeTruthy()
  rerender(view(<p>No AI connected</p>))
  expect(screen.getByText("No AI connected")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Model" })).toBeNull()
})
