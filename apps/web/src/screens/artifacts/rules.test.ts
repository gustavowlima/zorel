import { expect, test } from "vitest"
import type { ArtifactFolder, ArtifactMeta } from "@zorel/client"
import { type Entry, chipCounts, entriesOf, filterEntries, rowsOf, sortEntries } from "./rules"
import { agentAvatarMenu, headerMenu, listItemMenu, newMenu, trashItemMenu } from "../../artifacts/shell/menus"

const NOW = new Date(2026, 11, 6, 15).getTime()
const art = (id: string, over: Partial<ArtifactMeta> = {}): ArtifactMeta => ({
  id, kind: "document", title: id, excerpt: "", ownerType: "person", ownerId: "p1", chatId: null, projectId: null, source: "own", currentVersion: 1, trashedAt: null, hasThumb: false, access: "edit", createdAt: NOW, updatedAt: NOW, ...over
})

const fol = (id: string, over: Partial<ArtifactFolder> = {}): ArtifactFolder => ({ id, name: id, parentId: null, createdBy: "p1", canManage: true, access: "edit", createdAt: NOW, updatedAt: NOW, ...over })
const ids = (es: readonly Entry[]) => es.map((e) => (e.type === "folder" ? e.folder.id : e.artifact.id))
const E = (artifacts: ArtifactMeta[], folders: ArtifactFolder[] = []) => entriesOf(artifacts, folders)

test("html and diagram count under the file chip, and the owner filter narrows the counts", () => {
  const items = [art("a"), art("b", { kind: "html" }), art("c", { kind: "diagram", ownerType: "agent" }), art("d", { kind: "sheet", ownerType: "agent" })]
  expect(chipCounts(E(items), "all")).toMatchObject({ document: 1, sheet: 1, file: 2, board: 0 })
  expect(chipCounts(E(items), "agents")).toMatchObject({ document: 0, sheet: 1, file: 1 })
  expect(ids(filterEntries(E(items), { chip: "file", owner: "all" }))).toEqual(["b", "c"])
  expect(ids(filterEntries(E(items), { chip: null, owner: "people" }))).toEqual(["a", "b"])
})

test("the Document tables filter keeps only what a document owns", () => {
  const items = [art("a"), art("t", { kind: "table", parentId: "a" }), art("u", { kind: "table" })]
  expect(ids(filterEntries(E(items), { chip: null, owner: "all", owned: true }))).toEqual(["t"])
  expect(ids(filterEntries(E(items), { chip: null, owner: "all" }))).toEqual(["a", "t", "u"])
})

test("rows are a heading then its items, newest group first", () => {
  const rows = rowsOf(E([art("new"), art("old", { updatedAt: NOW - 40 * 86_400_000 })]), NOW)
  expect(rows.map((r) => (r.type === "heading" ? r.key : ids([r.entry])[0]))).toEqual(["today", "new", "older", "old"])
})

test("folders are a type: they count under their own chip, sort and group with the artifacts by the active order", () => {
  const entries = E([art("a", { updatedAt: NOW - 1000 }), art("b", { updatedAt: NOW - 3000 })], [fol("f", { updatedAt: NOW - 2000 }), fol("g", { updatedAt: NOW - 9 * 86_400_000 })])
  expect(chipCounts(entries, "all").folder).toBe(2)
  expect(ids(sortEntries(entries, "updated"))).toEqual(["a", "f", "b", "g"])
  expect(ids(sortEntries(entries, "title"))).toEqual(["a", "b", "f", "g"])
  expect(ids(filterEntries(entries, { chip: "folder", owner: "all" }))).toEqual(["f", "g"])
  expect(ids(filterEntries(entries, { chip: null, owner: "agents" }))).toEqual([])
  const rows = rowsOf(sortEntries(entries, "updated"), NOW)
  expect(rows.map((r) => (r.type === "heading" ? r.key : ids([r.entry])[0]))).toEqual(["today", "a", "f", "b", "month", "g"])
})

const last = (entries: ReturnType<typeof listItemMenu>) => entries[entries.length - 1]!

test("destructive rows come last and are disabled for a viewer", () => {
  for (const menu of [listItemMenu, trashItemMenu, headerMenu]) {
    expect(last(menu(art("x")))).toMatchObject({ type: "item", danger: true, disabled: false })
    expect(last(menu(art("x", { access: "view" })))).toMatchObject({ danger: true, disabled: true })
  }
})

test("the New menu offers a folder, the three editable kinds, then upload (tables are made inside a document)", () => {
  expect(newMenu().flatMap((e) => (e.type === "item" ? [e.id] : []))).toEqual(["new:folder", "new:document", "new:sheet", "new:board", "upload"])
  expect(agentAvatarMenu([{ id: "a1", name: "Rita" }])).toEqual([expect.objectContaining({ id: "agent:a1" })])
})

test("sorting by title or creation is flat and does not touch the input", () => {
  const items = E([art("b", { title: "Beta", createdAt: 1, updatedAt: 1 }), art("a", { title: "alpha", createdAt: 3, updatedAt: 2 }), art("c", { title: "Gamma 10", createdAt: 2, updatedAt: 3 })])
  expect(ids(sortEntries(items, "title"))).toEqual(["a", "b", "c"])
  expect(ids(sortEntries(items, "titleDesc"))).toEqual(["c", "b", "a"])
  expect(ids(sortEntries(items, "created"))).toEqual(["a", "c", "b"])
  expect(ids(sortEntries(items, "updated"))).toEqual(["c", "a", "b"])
  expect(ids(items)).toEqual(["b", "a", "c"])
})

test("active filters list only what narrows the list, in chip order", async () => {
  const { activeFilters } = await import("./rules")
  expect(activeFilters({ q: "  ", chip: null, owner: "all", owned: false })).toEqual([])
  expect(activeFilters({ q: "plan", chip: "sheet", owner: "agents", owned: true })).toEqual(["q", "chip", "owner", "owned"])
  expect(activeFilters({ q: "", chip: null, owner: "people" })).toEqual(["owner"])
})
