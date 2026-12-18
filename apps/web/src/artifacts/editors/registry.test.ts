import { readPages } from "@zorel/doc-core"
import { expect, test } from "vitest"
import { EDITORS } from "./registry"

test("every editable kind loads a module with an Editor, menus and a Diff", async () => {
  expect(Object.keys(EDITORS).sort()).toEqual(["board", "document", "sheet", "table"])
  for (const load of Object.values(EDITORS)) {
    const { default: mod } = await load()
    expect(typeof mod.Editor).toBe("function")
    expect(typeof mod.Diff).toBe("function")
    expect(mod.menus).toBeTypeOf("object")
  }
})

const bytes = (value: unknown) => new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value))

test("the board and the sheet open an old version as a local room; garbage gives none", async () => {
  const board = (await EDITORS.board()).default.roomOfSnapshot!
  const sheet = (await EDITORS.sheet()).default.roomOfSnapshot!
  expect(board(new Uint8Array())?.doc).toBeTruthy()
  expect(board(bytes("not a board"))).toBeNull()
  expect(sheet(bytes("{}"))).toBeNull()
  expect(sheet(bytes("nope"))).toBeNull()
})

test("a document opens an old version as a local room with its pages; a malformed pages file gives none", async () => {
  const doc = (await EDITORS.document()).default.roomOfSnapshot!
  const one = doc(bytes("# Plan\n\ntext\n"))
  expect(readPages(one!.doc)).toEqual([{ id: "p1", title: "" }])
  const many = doc(bytes({ format: "zorel-doc", version: 1, pages: [{ id: "p1", title: "A", markdown: "x" }, { id: "k3f9aa", title: "B", markdown: "# H\n\ny" }] }))
  expect(readPages(many!.doc).map((p) => p.title)).toEqual(["A", "B"])
  expect(doc(bytes({ format: "zorel-doc", version: 1, pages: [] }))).toBeNull()
})

test("the table opens an old version as a local room; garbage gives none", async () => {
  const table = (await EDITORS.table()).default.roomOfSnapshot!
  const saved = new TextEncoder().encode(JSON.stringify({ format: "zorel-table", version: 1, fields: [{ id: "f", name: "Title", type: "text" }], views: [{ id: "v", name: "Table", filter: [], sort: [], hidden: [] }], records: [] }))
  expect(table(saved)?.doc).toBeTruthy()
  expect(table(new TextEncoder().encode("nope"))).toBeNull()
})
