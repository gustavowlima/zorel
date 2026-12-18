import { describe, expect, test } from "bun:test"
import * as Y from "yjs"
import { FIRST_PAGE, PageError } from "./pages"
import { ensurePages, fieldOf, livePages, observePages, readPages } from "./pages-y"

const ids = (doc: Y.Doc) => readPages(doc).map((page) => page.id)

describe("pages in a Y.Doc", () => {
  test("a document with no structure reads as its one first page, whose text is the old fragment", () => {
    const doc = new Y.Doc()
    expect(readPages(doc)).toEqual([{ id: FIRST_PAGE, title: "" }])
    expect(fieldOf(FIRST_PAGE)).toBe("default")
    expect(fieldOf("ab12cd")).toBe("page-ab12cd")
  })
  test("add, rename, move, remove keep the order and the rule of one page", () => {
    const doc = new Y.Doc()
    const a = livePages.add(doc, "A")
    const b = livePages.add(doc, "B", FIRST_PAGE)
    expect(ids(doc)).toEqual([FIRST_PAGE, b, a])
    livePages.rename(doc, a, "Alpha")
    livePages.move(doc, a, 0)
    expect(readPages(doc).map((page) => page.title)).toEqual(["Alpha", "", "B"])
    livePages.remove(doc, a)
    livePages.remove(doc, b)
    expect(() => livePages.remove(doc, FIRST_PAGE)).toThrow(PageError)
  })
  test("removing a page empties its fragment", () => {
    const doc = new Y.Doc()
    const a = livePages.add(doc, "A")
    doc.getXmlFragment(fieldOf(a)).insert(0, [new Y.XmlElement("paragraph")])
    livePages.remove(doc, a)
    expect(doc.getXmlFragment(fieldOf(a)).length).toBe(0)
  })
  test("duplicate clones the blocks after the original", () => {
    const doc = new Y.Doc()
    doc.getXmlFragment("default").insert(0, [new Y.XmlElement("paragraph")])
    const copy = livePages.duplicate(doc, FIRST_PAGE, "Copy")
    expect(ids(doc)).toEqual([FIRST_PAGE, copy])
    expect(doc.getXmlFragment(fieldOf(copy)).length).toBe(1)
  })
  test("two clients that set the structure up at once converge on one list", () => {
    const one = new Y.Doc()
    const two = new Y.Doc()
    ensurePages(one)
    ensurePages(two)
    Y.applyUpdate(two, Y.encodeStateAsUpdate(one))
    Y.applyUpdate(one, Y.encodeStateAsUpdate(two))
    expect(ids(one)).toEqual([FIRST_PAGE])
    expect(ids(two)).toEqual([FIRST_PAGE])
  })
  test("observers hear the changes", () => {
    const doc = new Y.Doc()
    let heard = 0
    const stop = observePages(doc, () => heard++)
    livePages.add(doc, "A")
    stop()
    const after = heard
    livePages.add(doc, "B")
    expect(heard).toBeGreaterThan(0)
    expect(heard).toBe(after)
  })
})

import { headingsOfPage, targetExists } from "./y-headings"
describe("headings read from a page's fragment", () => {
  const heading = (id: string, text: string) => {
    const el = new Y.XmlElement("heading")
    el.setAttribute("id", id)
    el.setAttribute("level", "2")
    const t = new Y.XmlText()
    t.insert(0, text)
    el.insert(0, [t])
    return el
  }
  test("lists the headings with ids and tells whether a target is there", () => {
    const doc = new Y.Doc()
    const two = livePages.add(doc, "Two")
    doc.getXmlFragment(fieldOf(two)).insert(0, [heading("abcd1234", "Goals")])
    expect(headingsOfPage(doc, two)).toEqual([{ id: "abcd1234", level: 2, text: "Goals" }])
    const pages = readPages(doc)
    expect(targetExists(doc, pages, { page: two, block: "abcd1234" })).toBe(true)
    expect(targetExists(doc, pages, { page: two, block: "zzzz9999" })).toBe(false)
    expect(targetExists(doc, pages, { page: "gone00" })).toBe(false)
    expect(targetExists(doc, pages, {})).toBe(true)
  })
})
