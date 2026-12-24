// Doc range comments: a selection becomes two Yjs relative positions, the range follows concurrent edits, and a range whose
// text was deleted is orphaned (told to the engine once, never drawn).
import { act, cleanup, render, waitFor } from "@testing-library/react"
import { Editor } from "@tiptap/core"
import Collaboration from "@tiptap/extension-collaboration"
import { createCommentStore, type Thread } from "@zorel/client"
import { createExtensions } from "@zorel/doc-core"
import { afterEach, describe, expect, test, vi } from "vitest"
import { CommentsProvider } from "../../comments/use-comments"
import { artifactOf } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { placeOf, rangeAnchor, rankOf } from "./comment-anchors"
import { DocEditor } from "./doc-editor"

const setOrphaned = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => ({})))
vi.mock("../../../engine", () => ({
  engine: { comments: { setOrphaned }, panels: { team: async () => undefined, agents: async () => [] } }
}))

// A living editor reads the DOM up to 20 ms after a change: left open, it does so after jsdom is gone and fails the run.
const open: Array<Editor> = []
afterEach(() => {
  cleanup()
  for (const editor of open.splice(0)) editor.destroy()
  vi.clearAllMocks()
})

const bare = (room: ReturnType<typeof testRooms>[number]) => {
  const editor = new Editor({ extensions: [...createExtensions(undefined, { rich: true }).map((e) => (e.name === "starterKit" ? e.configure({ undoRedo: false }) : e)), Collaboration.configure({ document: room.doc, field: "default" })] })
  open.push(editor)
  return editor
}
const text = (room: ReturnType<typeof testRooms>[number], content: string) => {
  const editor = bare(room)
  editor.commands.setContent(`<p>${content}</p>`)
  return editor
}
const find = (editor: Editor, word: string) => {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (at === -1 && node.isText && node.text!.includes(word)) at = pos + node.text!.indexOf(word)
    return at === -1
  })
  return { from: at, to: at + word.length }
}

describe("anchors", () => {
  test("a selection is a range of two relative positions with its quote; nothing selected is no anchor", () => {
    const [a] = testRooms(1)
    const editor = text(a!, "Hello brave new world")
    expect(rangeAnchor(editor.state)).toBeNull()
    editor.commands.setTextSelection(find(editor, "brave"))
    const anchor = rangeAnchor(editor.state)!
    expect(anchor).toMatchObject({ kind: "document", v: 1, quote: "brave" })
    expect(anchor.kind === "document" && Object.keys(anchor.range ?? {})).toEqual(["start", "end"])
    expect(placeOf(editor.state, anchor)).toEqual(find(editor, "brave"))
    expect(rankOf(editor.state, anchor)).toBe(find(editor, "brave").from)
  })

  test("a concurrent edit before the range shifts it and it keeps wrapping the same words", () => {
    const [a, b] = testRooms(2)
    const ea = text(a!, "Hello brave new world")
    const eb = bare(b!)
    ea.commands.setTextSelection(find(ea, "brave"))
    const anchor = rangeAnchor(ea.state)!
    eb.commands.insertContentAt(1, "Well, ")
    const place = placeOf(ea.state, anchor)
    expect(place).toEqual(find(ea, "brave"))
    expect(ea.state.doc.textBetween((place as { from: number }).from, (place as { to: number }).to)).toBe("brave")
    expect(find(ea, "brave").from).toBeGreaterThan(7)
  })

  test("the same anchor reads the same words on the other client", () => {
    const [a, b] = testRooms(2)
    const ea = text(a!, "Hello brave new world")
    const eb = bare(b!)
    ea.commands.setTextSelection(find(ea, "new world"))
    const place = placeOf(eb.state, rangeAnchor(ea.state)!)
    expect(eb.state.doc.textBetween((place as { from: number }).from, (place as { to: number }).to)).toBe("new world")
  })

  test("deleting the text collapses the range: gone", () => {
    const [a, b] = testRooms(2)
    const ea = text(a!, "Hello brave new world")
    const eb = bare(b!)
    ea.commands.setTextSelection(find(ea, "brave"))
    const anchor = rangeAnchor(ea.state)!
    eb.commands.deleteRange(find(eb, "brave"))
    expect(placeOf(ea.state, anchor)).toBe("gone")
  })

  test("text the room has not brought yet is pending, never gone", () => {
    const [a] = testRooms(1)
    const [lonely] = testRooms(1)
    const ea = text(a!, "Hello brave new world")
    ea.commands.setTextSelection(find(ea, "brave"))
    const anchor = rangeAnchor(ea.state)!
    expect(placeOf(bare(lonely!).state, anchor)).toBe("pending")
  })

  test("a block anchor has no range to place", () => {
    const [a] = testRooms(1)
    expect(placeOf(text(a!, "x").state, { kind: "document", v: 1, block: "b1" })).toBe("unplaced")
  })
})

// The editor itself: the highlight, and the orphan told once.
const thread = (over: Partial<Thread> & Pick<Thread, "id" | "anchor">): Thread => ({
  artifact: "d1", author: { kind: "person", id: "p1" }, status: "open", orphaned: false, createdAt: 1, lastAt: 1, rev: 1, count: 1,
  comments: [{ id: `${over.id}-c`, thread: over.id, author: { kind: "person", id: "p1" }, body: "Why?", createdAt: 1, mentions: [] }],
  ...over
})

function mountWith(access: "edit" | "comment", build: (room: ReturnType<typeof testRooms>[number]) => Thread[]) {
  const [room, peer] = testRooms(2)
  const ea = text(room!, "Hello brave new world")
  const threads = build(room!)
  const api = { list: async () => threads, start: vi.fn(), reply: vi.fn(), resolve: vi.fn(), reopen: vi.fn(), edit: vi.fn(), remove: vi.fn() }
  const store = createCommentStore(api as never, undefined, { retryMs: 1e9 })
  const artifact = { ...artifactOf("document"), id: "d1", access }
  const view = render(
    <CommentsProvider artifact={artifact} store={store}>
      <DocEditor artifact={artifact} room={room!} readOnly={access !== "edit"} onSelection={vi.fn()} onMenu={vi.fn()} />
    </CommentsProvider>
  )
  return { room: room!, peer: peer!, ea, ...view }
}
const marked = () => [...document.querySelectorAll(".doc-cm")].map((el) => el.textContent).join("|")

describe("the editor", () => {
  test.each([
    ["a list item", "<ul><li><p>first</p></li><li><p>second line here</p></li></ul>", "line", "LI"],
    ["a table cell", "<table><tbody><tr><td><p>cell one</p></td><td><p>cell two</p></td></tr></tbody></table>", "two", "TD"]
  ])("the margin dot of a comment in %s sits in that text block, on its first line", async (_name, html, word, tag) => {
    mountWith("edit", (room) => {
      const e = bare(room)
      e.commands.setContent(html)
      e.commands.setTextSelection(find(e, word))
      return [thread({ id: "t1", anchor: rangeAnchor(e.state)! })]
    })
    await waitFor(() => expect(document.querySelectorAll(".doc-cm-dot")).toHaveLength(1))
    const dot = document.querySelector(".doc-cm-dot")!
    expect(dot.closest(tag)).toBeTruthy()
    expect(dot.parentElement?.tagName).toBe("P")
    expect(dot.parentElement?.firstChild).toBe(dot) // at the start of the block: its first line
    expect(dot.closest(".doc-cm-block")?.getAttribute("data-comments")).toBe("t1")
  })


  test("an open thread tints its range; a resolved one draws nothing; the range follows a remote edit", async () => {
    const { ea, peer } = mountWith("edit", (room) => {
      const e = bare(room)
      e.commands.setTextSelection(find(e, "brave"))
      const open = rangeAnchor(e.state)!
      e.commands.setTextSelection(find(e, "world"))
      return [thread({ id: "t1", anchor: open }), thread({ id: "t2", status: "resolved", anchor: rangeAnchor(e.state)! })]
    })
    await waitFor(() => expect(marked()).toBe("brave"))
    expect(document.querySelector(".doc-cm-block")?.getAttribute("data-comments")).toBe("t1")
    expect(document.querySelectorAll(".doc-cm-dot")).toHaveLength(1)
    act(() => void bare(peer).commands.insertContentAt(1, "Well, "))
    await waitFor(() => expect(document.body.textContent).toContain("Well, Hello brave"))
    expect(marked()).toBe("brave")
    expect(ea).toBeTruthy()
    expect(setOrphaned).not.toHaveBeenCalled()
  })

  test("deleted text: the highlight goes and the engine is told once", async () => {
    const { peer } = mountWith("edit", (room) => {
      const e = bare(room)
      e.commands.setTextSelection(find(e, "brave"))
      return [thread({ id: "t1", anchor: rangeAnchor(e.state)! })]
    })
    await waitFor(() => expect(marked()).toBe("brave"))
    const eb = bare(peer)
    act(() => void eb.commands.deleteRange(find(eb, "brave")))
    await waitFor(() => expect(setOrphaned).toHaveBeenCalledWith("d1", "t1", true))
    expect(marked()).toBe("")
    act(() => void eb.commands.insertContentAt(1, "More "))
    await new Promise((r) => setTimeout(r, 50))
    expect(setOrphaned).toHaveBeenCalledTimes(1)
  })

  test("a commenter (read-only editor) still sees the highlight but never tells the engine", async () => {
    const { peer } = mountWith("comment", (room) => {
      const e = bare(room)
      e.commands.setTextSelection(find(e, "brave"))
      return [thread({ id: "t1", anchor: rangeAnchor(e.state)! })]
    })
    await waitFor(() => expect(marked()).toBe("brave"))
    const eb = bare(peer)
    act(() => void eb.commands.deleteRange(find(eb, "brave")))
    await waitFor(() => expect(marked()).toBe(""))
    expect(setOrphaned).not.toHaveBeenCalled()
  })
})
