// The document editor module against in-memory rooms: the module contract, two clients converging, and the pure parts.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap"
import { createExtensions, fromTree, type PMNode, write as writeMarkdown } from "@zorel/doc-core"
import { afterEach, describe, expect, test, vi } from "vitest"
import { artifactOf, editorModuleContract } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { caretAwareness, hueToHex, inkOn } from "./awareness"
import { menus } from "./menus"
import { sectionAt, selectionContext } from "./selection-context"
import { DocEditor } from "./doc-editor"
import { HistoryButtons } from "../../shared/history"
import { safeHref } from "./panels"
import DocModule from "./index"

editorModuleContract("document", () => import("./index"), "document", ["selection", "block", "link", "image", "table"])

afterEach(cleanup)
const schema = getSchema(createExtensions(undefined, { rich: true }))
const write = (doc: import("yjs").Doc, content: object[]) =>
  act(() => void prosemirrorJSONToYXmlFragment(schema, { type: "doc", content }, doc.getXmlFragment("default")))
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })

describe("live fields", () => {
  test("a field draws its value from the facts and redraws when they change", async () => {
    const [room] = testRooms(1)
    const props = { artifact: artifactOf("document"), room: room!, readOnly: false, onSelection: vi.fn(), onMenu: vi.fn() }
    const { rerender } = render(<DocEditor {...props} facts={{ lastEditor: "Rita" }} />)
    write(room!.doc, [{ type: "paragraph", content: [{ type: "text", text: "By " }, { type: "field", attrs: { kind: "lastEditor" } }] }])
    await waitFor(() => expect(screen.getByText("Rita")).toBeTruthy())
    rerender(<DocEditor {...props} facts={{ lastEditor: "Tom" }} />)
    await waitFor(() => expect(screen.getByText("Tom")).toBeTruthy())
    expect(screen.queryByText("Rita")).toBeNull()
  })
})

describe("document editor", () => {
  test("two clients see each other's text", async () => {
    const [a, b] = testRooms(2)
    render(<DocEditor artifact={artifactOf("document")} room={a!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
    render(<DocEditor artifact={artifactOf("document")} room={b!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
    write(a!.doc, [para("Hello from A")])
    await waitFor(() => expect(screen.getAllByText("Hello from A")).toHaveLength(2))
  })
  test("read-only text is not editable and has no tools", () => {
    const [room] = testRooms(1)
    render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
    expect(screen.queryAllByRole("button")).toEqual([])
    expect(screen.getByRole("textbox").getAttribute("contenteditable")).toBe("false")
  })
  test("editable: undo and redo are offered, disabled while there is no history; read-only has neither them nor a dock", () => {
    const [room] = testRooms(1)
    render(<><HistoryButtons /><DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} /></>)
    expect(screen.getByRole("toolbar", { name: /document tools|ferramentas do documento/i })).toBeTruthy()
    expect((screen.getByRole("button", { name: /^undo$/i }) as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    render(<><HistoryButtons /><DocEditor artifact={artifactOf("document")} room={room!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} /></>)
    expect(screen.queryByRole("toolbar")).toBeNull()
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  })
  test("module registers an Editor, menus and Diff", () => {
    expect(DocModule.Editor).toBe(DocEditor)
    expect(Object.keys(DocModule.menus).sort()).toEqual(["block", "image", "link", "selection", "table"])
  })
})

const markdown = (doc: import("yjs").Doc) => writeMarkdown(fromTree(yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment("default"), schema).toJSON() as PMNode))

describe("rich tools", () => {
  test("an address is safe only when it is http(s), mailto or relative", () => {
    expect([safeHref("https://a.b"), safeHref("mailto:a@b.c"), safeHref("/x"), safeHref("javascript:alert(1)"), safeHref("data:text/html,x")]).toEqual([true, true, true, false, false])
    expect(["\tjavascript:alert(1)", "\n javascript:alert(1)", "java\tscript:alert(1)", "\u0001data:text/html,x", " JavaScript:x"].map(safeHref)).toEqual([false, false, false, false, false])
    expect(["\thttps://a.b", "  /x"].map(safeHref)).toEqual([true, true])
  })
  test("a document with a table, an image and styled text shows them and writes them back", async () => {
    const [a] = testRooms(1)
    render(<DocEditor artifact={artifactOf("document")} room={a!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
    const cell = (type: string, text: string) => ({ type, content: [para(text)] })
    write(a!.doc, [
      { type: "table", attrs: { source: null, align: "[]" }, content: [{ type: "tableRow", content: [cell("tableHeader", "H")] }, { type: "tableRow", content: [cell("tableCell", "c")] }] },
      { type: "paragraph", content: [{ type: "text", text: "big", marks: [{ type: "underline" }, { type: "textStyle", attrs: { fontFamily: "Georgia", fontSize: "24px" } }] }] }
    ])
    await waitFor(() => expect(screen.getByText("big")).toBeTruthy())
    expect(document.querySelector("th")?.textContent).toBe("H")
    expect(markdown(a!.doc)).toBe('| H |\n| --- |\n| c |\n\n<span style="font-family:Georgia;font-size:24px"><u>big</u></span>\n')
  })
})

describe("caret awareness adapter", () => {
  test("hues become #rrggbb", () => {
    expect(hueToHex(0)).toMatch(/^#[0-9a-f]{6}$/)
    expect(hueToHex(-120)).toBe(hueToHex(240))
  })
  test("shows others with a derived user and keeps the cursor in the local presence", () => {
    const [a, b] = testRooms(2)
    const mine = caretAwareness(a!)
    const listener = vi.fn()
    mine.on("change", listener)
    mine.setLocalStateField("cursor", { anchor: 1, head: 2 })
    mine.setLocalStateField("user", { name: "ignored", color: "#fff" })
    expect(listener).toHaveBeenCalled()
    expect(mine.getLocalState()).toMatchObject({ cursor: { anchor: 1, head: 2 }, user: { name: "Person 1" } })
    const seen = caretAwareness(b!).getStates().get(a!.doc.clientID)
    expect(seen).toMatchObject({ cursor: { anchor: 1, head: 2 }, user: { color: hueToHex(0) } })
    mine.off("change", listener)
    listener.mockClear()
    mine.setLocalStateField("cursor", null)
    expect(listener).not.toHaveBeenCalled()
  })
})

describe("selection context", () => {
  const tree = { type: "doc", content: [para("intro"), { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Plan" }] }, para("body"), { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Risks" }] }, para("none")] }
  test("the most specific section holds the block", () => {
    expect(sectionAt(tree, 0)?.id).toBe("s0")
    expect(sectionAt(tree, 2)?.id).toBe("s1")
    expect(sectionAt(tree, 4)?.id).toBe("s2")
  })
  test("label, target, version and a capped excerpt", () => {
    const ctx = selectionContext({ artifact: { ...artifactOf("document"), currentVersion: 7 }, tree, blockIndex: 4, excerpt: "x".repeat(5000), fallbackLabel: "Selection" })
    expect(ctx).toMatchObject({ artifactId: "art1", kind: "document", version: 7, label: "Risks", target: "s2" })
    expect(ctx.excerpt?.length).toBe(4000)
  })
})

describe("menus", () => {
  test("read-only keeps only asking the agent (and opening a link)", () => {
    const ids = (target: string, readOnly: boolean) => menus[target]!({ readOnly, target: "" }).flatMap((e) => (e.type === "item" ? [e.id] : []))
    expect(ids("selection", true)).toEqual(["ask"])
    expect(ids("block", true)).toEqual(["ask"])
    expect(ids("link", true)).toEqual(["openLink"])
    expect(ids("link", false)).toContain("removeLink")
    expect(ids("image", true)).toEqual(["ask"])
    expect(ids("table", true)).toEqual(["ask"])
    expect(ids("image", false)).toEqual(["ask", "imageAlt", "imageRemove"])
    expect(ids("table", false)).toEqual(["ask", "rowBefore", "rowAfter", "colBefore", "colAfter", "rowDelete", "colDelete", "tableDelete"])
  })
})

describe("caret label ink and the dock counter", () => {
  test("ink follows the background's luminance", () => {
    expect(inkOn("#ffff00")).toBe("dark")
    expect(inkOn("#1a1a80")).toBe("light")
    expect(inkOn("var(--color-accent)")).toBe("light")
  })
  test("the … menu says the document's word count", async () => {
    const [room] = testRooms(1)
    render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
    write(room!.doc, [para("one two three")])
    fireEvent.click(await screen.findByRole("button", { name: "More options" }))
    expect(await screen.findByText(/3 words/)).toBeTruthy()
  })
})
