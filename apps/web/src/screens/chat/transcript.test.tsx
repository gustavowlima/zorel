// The transcript's reading place and the question that arrives, with the list replaced by a stand-in that records what the
// transcript asks of it (jsdom has no layout; the list's own behaviour is the library's).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const ctl = vi.hoisted(() => ({
  anchor: undefined as { key: string; offset: number } | undefined,
  calls: [] as unknown[][],
  failKey: false,
  onScroll: undefined as ((event: unknown) => void) | undefined
}))
vi.mock("@legendapp/list/react", async () => {
  const React = await import("react")
  const LegendList = React.forwardRef((props: any, ref) => {
    ctl.onScroll = props.onScroll
    // As the real list: the handle is dropped when the list unmounts (a layout cleanup, after its parent's).
    React.useImperativeHandle(ref, () => ({
      anchorVisibleContent: () => ctl.anchor,
      scrollToKey: (p: unknown) => (ctl.calls.push(["key", p]), ctl.failKey ? Promise.reject(new Error("no such row")) : Promise.resolve()),
      scrollToEnd: () => (ctl.calls.push(["end"]), Promise.resolve())
    }))
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: the mock forwards the role and label the real list receives.
    return <div role={props.role} aria-label={props["aria-label"]}>{props.data.map((item: unknown) => <div key={props.keyExtractor(item)}>{props.renderItem({ item })}</div>)}</div>
  })
  return { LegendList }
})
// The live row holds the question card's answer field.
vi.mock("./rows/timeline-row", () => ({ TimelineRow: ({ row }: { row: { key: string } }) => (row.key === "t1" ? <input data-ask-id="q1" aria-label="answer" /> : <span>{row.key}</span>) }))

import { Transcript } from "./transcript"
import type { Row } from "./model/rules"

const rows: Row[] = [
  ...Array.from({ length: 6 }, (_, index): Row => ({ kind: "message", key: `m${index}`, index })),
  { kind: "note", key: "note-0", index: 0 },
  { kind: "live", key: "t1", turnId: "t1" }
]
const view = (over: Partial<Parameters<typeof Transcript>[0]> = {}) => <Transcript chatId="c1" rows={rows} loaded reveal={undefined} label="Transcript" marks={[]} {...over} />
const READING = "zorel.reading."
const away = () => act(() => ctl.onScroll!({ nativeEvent: { contentOffset: { y: 0 }, contentSize: { height: 5000 }, layoutMeasurement: { height: 600 } } }))
const atTail = () => act(() => ctl.onScroll!({ nativeEvent: { contentOffset: { y: 4400 }, contentSize: { height: 5000 }, layoutMeasurement: { height: 600 } } }))
const saved = (chatId: string) => localStorage.getItem(READING + chatId)

beforeEach(() => {
  setLocale("en")
  localStorage.clear()
  ctl.anchor = undefined
  ctl.calls = []
  ctl.failKey = false
})
afterEach(cleanup)

test("leaving the chat right after a scroll still saves the place (the list is asked before it goes)", () => {
  const { unmount } = render(view())
  away()
  ctl.anchor = { key: "m3", offset: 20 }
  unmount()
  expect(JSON.parse(saved("c1")!)).toEqual({ atEnd: false, key: "m3", offset: 20 })
})

test("a place in a note or the live reply is saved as the message above it", () => {
  const { unmount } = render(view())
  away()
  ctl.anchor = { key: "note-0", offset: 7 }
  unmount()
  expect(JSON.parse(saved("c1")!)).toEqual({ atEnd: false, key: "m5", offset: 0 })
})

test("scrolling back to the tail forgets the place (it opens at the end again)", async () => {
  localStorage.setItem(READING + "c1", JSON.stringify({ atEnd: false, key: "m2", offset: 0 }))
  const { unmount } = render(view())
  await act(async () => {}) // the saved place is back: from here the scrolls are saved
  atTail()
  unmount()
  expect(saved("c1")).toBeNull()
})

test("opening a chat puts the saved place back: the row, and how far into it", () => {
  localStorage.setItem(READING + "c1", JSON.stringify({ atEnd: false, key: "m3", offset: 20 }))
  render(view())
  expect(ctl.calls).toContainEqual(["key", { key: "m3", viewOffset: -20, viewPosition: 0, animated: false }])
})

test("a saved place whose row is gone, or a link to a message, opens at the end instead", () => {
  localStorage.setItem(READING + "c1", JSON.stringify({ atEnd: false, key: "gone", offset: 5 }))
  render(view())
  expect(ctl.calls.filter(([kind]) => kind === "key")).toEqual([])
  cleanup()
  localStorage.setItem(READING + "c1", JSON.stringify({ atEnd: false, key: "m3", offset: 5 }))
  render(view({ reveal: { key: "m1", nonce: 1 } }))
  expect(ctl.calls.filter(([kind, p]) => kind === "key" && (p as { key: string }).key === "m3")).toEqual([])
})

test("a restore that fails is logged, not left unhandled, and saving then goes on", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {})
  localStorage.setItem(READING + "c1", JSON.stringify({ atEnd: false, key: "m3", offset: 5 }))
  ctl.failKey = true
  const { unmount } = render(view())
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  expect(error).toHaveBeenCalledWith("the reading place was not restored", expect.any(Error))
  away()
  ctl.anchor = { key: "m1", offset: 0 }
  unmount()
  expect(JSON.parse(saved("c1")!)).toMatchObject({ key: "m1" })
  error.mockRestore()
})

test("a place is saved under the chat it was read in (a list for another chat is a new one)", () => {
  const chat = (id: string) => <Transcript key={id} chatId={id} rows={rows} loaded reveal={undefined} label="Transcript" marks={[]} />
  const { rerender } = render(chat("a"))
  away()
  ctl.anchor = { key: "m2", offset: 3 }
  rerender(chat("b"))
  expect(JSON.parse(saved("a")!)).toMatchObject({ key: "m2" })
  expect(saved("b")).toBeNull()
})

test("a question that arrives while you follow the tail takes the list to the end", () => {
  const { rerender } = render(view())
  rerender(view({ asking: { id: "q1", key: "t1" } }))
  expect(ctl.calls).toContainEqual(["end"])
  expect(screen.queryByRole("button", { name: "The agent asked a question" })).toBeNull()
})

test("away from the tail it only says so, and the notice goes to the card", () => {
  const { rerender } = render(view())
  away()
  rerender(view({ asking: { id: "q1", key: "t1" } }))
  expect(ctl.calls).not.toContainEqual(["end"])
  fireEvent.click(screen.getByRole("button", { name: "The agent asked a question" }))
  expect(ctl.calls).toContainEqual(["key", { key: "t1", viewPosition: 1, animated: false }])
  expect(screen.queryByRole("button", { name: "The agent asked a question" })).toBeNull()
})

test("at the tail the answer box takes the keyboard (from an empty message box), unless you are writing", async () => {
  const { rerender } = render(view())
  rerender(view({ asking: { id: "q1", key: "t1" } }))
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  expect(document.activeElement).toBe(screen.getByLabelText("answer"))
  cleanup()
  const empty = render(<><textarea aria-label="message" />{view()}</>)
  screen.getByLabelText("message").focus()
  empty.rerender(<><textarea aria-label="message" />{view({ asking: { id: "q1", key: "t1" } })}</>)
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  expect(document.activeElement).toBe(screen.getByLabelText("answer"))
  cleanup()
  const box = render(<><textarea aria-label="message" defaultValue="half a sentence" />{view()}</>)
  screen.getByLabelText("message").focus()
  box.rerender(<><textarea aria-label="message" defaultValue="half a sentence" />{view({ asking: { id: "q1", key: "t1" } })}</>)
  await act(async () => { await new Promise((r) => setTimeout(r, 0)) })
  expect(document.activeElement).toBe(screen.getByLabelText("message"))
})

test("a question already waiting when the chat opens at a saved place only offers the notice", async () => {
  localStorage.setItem(READING + "c1", JSON.stringify({ atEnd: false, key: "m2", offset: 0 }))
  render(view({ asking: { id: "q1", key: "t1" } }))
  expect(ctl.calls).not.toContainEqual(["end"])
  await act(async () => {})
  away() // the restore lands away from the tail
  expect(screen.getByRole("button", { name: "The agent asked a question" })).toBeTruthy()
})
