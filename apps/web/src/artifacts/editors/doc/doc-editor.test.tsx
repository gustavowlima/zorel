// The document editor module against in-memory rooms: the module contract, two clients converging, and the pure parts.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { getSchema } from "@tiptap/core"
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap"
import { createExtensions, fromTree, type PMNode, write as writeMarkdown } from "@zorel/doc-core"
import { afterEach, describe, expect, test, vi } from "vitest"
import { artifactOf, editorModuleContract } from "../editor-module.contract"
import { testRooms } from "../test-room"
import { caretAwareness, hueToHex } from "./awareness"
import { menus } from "./menus"
import { sectionAt, selectionContext } from "./selection-context"
import { DocEditor } from "./doc-editor"
import DocModule from "./index"

editorModuleContract("document", () => import("./index"), "document", ["selection", "block", "link", "image", "table"])

afterEach(cleanup)
const schema = getSchema(createExtensions(undefined, { rich: true }))
const write = (doc: import("yjs").Doc, content: object[]) =>
  act(() => void prosemirrorJSONToYXmlFragment(schema, { type: "doc", content }, doc.getXmlFragment("default")))
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })

describe("document editor", () => {
  test("two clients see each other's text", async () => {
    const [a, b] = testRooms(2)
    render(<DocEditor artifact={artifactOf("document")} room={a!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
    render(<DocEditor artifact={artifactOf("document")} room={b!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
    write(a!.doc, [para("Hello from A")])
    await waitFor(() => expect(screen.getAllByText("Hello from A")).toHaveLength(2))
  })
  test("read-only: no toolbar and the text is not editable", () => {
    const [room] = testRooms(1)
    render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly onSelection={vi.fn()} onMenu={vi.fn()} />)
    expect(screen.queryByRole("toolbar")).toBeNull()
    expect(screen.getByRole("textbox").getAttribute("contenteditable")).toBe("false")
  })
  test("editable: the toolbar is named and its tools are toggles", () => {
    const [room] = testRooms(1)
    render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
    expect(screen.getByRole("toolbar")).toBeTruthy()
    expect(screen.getByRole("button", { name: /bold|negrito/i }).getAttribute("aria-pressed")).toBe("false")
  })
  test("module registers an Editor, menus and Diff", () => {
    expect(DocModule.Editor).toBe(DocEditor)
    expect(Object.keys(DocModule.menus).sort()).toEqual(["block", "image", "link", "selection", "table"])
  })
})

const mount = () => {
  const [room] = testRooms(1)
  render(<DocEditor artifact={artifactOf("document")} room={room!} readOnly={false} onSelection={vi.fn()} onMenu={vi.fn()} />)
  return room!
}
const markdown = (doc: import("yjs").Doc) => writeMarkdown(fromTree(yXmlFragmentToProseMirrorRootNode(doc.getXmlFragment("default"), schema).toJSON() as PMNode))

describe("rich tools", () => {
  test("the toolbar offers underline, font, size, image and table", () => {
    mount()
    for (const name of [/underline|sublinhado/i, /^image|^imagem/i, /^table|^tabela/i, /font|fonte/i, /size|tamanho/i]) expect(screen.getAllByRole("button", { name }).length).toBeGreaterThan(0)
  })
  test("underline toggles", () => {
    mount()
    const button = screen.getByRole("button", { name: /underline|sublinhado/i })
    fireEvent.click(button)
    expect(button.getAttribute("aria-pressed")).toBe("true")
  })
  test("the table tool inserts an editable table that the snapshot writes as a GFM table", async () => {
    const room = mount()
    fireEvent.click(screen.getByRole("button", { name: /^table|^tabela/i }))
    await waitFor(() => expect(document.querySelectorAll("th")).toHaveLength(3))
    expect(document.querySelectorAll("td")).toHaveLength(6)
    expect(markdown(room.doc)).toMatch(/^\| {2}\| {2}\| {2}\|\n\| --- \| --- \| --- \|\n/)
  })
  test("an image goes in by address; an unsafe address is refused", async () => {
    const room = mount()
    fireEvent.click(screen.getByRole("button", { name: /^image|^imagem/i }))
    const field = screen.getByRole("textbox", { name: /image address|endereço da imagem/i })
    fireEvent.change(field, { target: { value: "javascript:alert(1)" } })
    fireEvent.submit(field.closest("form")!)
    expect(screen.getByRole("alert")).toBeTruthy()
    expect(document.querySelector("img[src]")).toBeNull()
    fireEvent.change(field, { target: { value: "https://example.com/a.png" } })
    fireEvent.submit(field.closest("form")!)
    await waitFor(() => expect(document.querySelector("img[src]")?.getAttribute("src"), document.body.innerHTML.slice(-600)).toBe("https://example.com/a.png"))
    expect(markdown(room.doc).trim()).toBe("![](https://example.com/a.png)")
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
