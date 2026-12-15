import { describe, expect, test } from "bun:test"
import { addPage, deletePage, duplicatePage, FIRST_PAGE, movePage, newPageId, type PageEntry, PageError, renamePage, reorderPages } from "./pages"

const list = (...ids: string[]): PageEntry[] => ids.map((id) => ({ id, title: id.toUpperCase() }))
const ids = (pages: readonly PageEntry[]) => pages.map((page) => page.id).join(",")

describe("page list operations", () => {
  const cases: Array<[string, () => readonly PageEntry[], string]> = [
    ["add at the end", () => addPage(list("p1", "a1"), { id: "b1", title: "B" }), "p1,a1,b1"],
    ["add after a page", () => addPage(list("p1", "a1"), { id: "b1", title: "B" }, "p1"), "p1,b1,a1"],
    ["duplicate goes right after the original", () => duplicatePage(list("p1", "a1"), "p1", { id: "c1", title: "C" }), "p1,c1,a1"],
    ["delete", () => deletePage(list("p1", "a1"), "p1"), "a1"],
    ["move to the front", () => movePage(list("p1", "a1", "b1"), "b1", 0), "b1,p1,a1"],
    ["move past the end clamps", () => movePage(list("p1", "a1", "b1"), "p1", 99), "a1,b1,p1"],
    ["reorder by ids", () => reorderPages(list("p1", "a1", "b1"), ["a1", "b1", "p1"]), "a1,b1,p1"]
  ]
  for (const [name, run, expected] of cases) test(name, () => expect(ids(run())).toBe(expected))

  test("rename cleans the title", () => expect(renamePage(list("p1"), "p1", "  New \n name ")[0]!.title).toBe("New name"))

  const refusals: Array<[string, () => unknown]> = [
    ["deleting the last page", () => deletePage(list("p1"), "p1")],
    ["an unknown page", () => renamePage(list("p1"), "zz", "x")],
    ["a repeated id", () => addPage(list("p1"), { id: "p1", title: "x" })],
    ["a reorder that skips a page", () => reorderPages(list("p1", "a1"), ["p1"])],
    ["a reorder that repeats a page", () => reorderPages(list("p1", "a1"), ["p1", "p1"])]
  ]
  for (const [name, run] of refusals) test(`refuses ${name}`, () => expect(run).toThrow(PageError))

  test("ids are short, never the first page's and never one in use", () => {
    const taken = new Set([FIRST_PAGE, "abcdef"])
    const seq = [0, 0, 0, 0, 0, 0, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]
    let n = 0
    const id = newPageId(taken, () => seq[n++ % seq.length]!)
    expect(id).toMatch(/^[a-z][a-z0-9]{5}$/)
    expect(taken.has(id)).toBe(false)
  })
})
