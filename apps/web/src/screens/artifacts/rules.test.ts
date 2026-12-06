import { expect, test } from "vitest"
import type { ArtifactMeta } from "@zorel/client"
import { chipCounts, filterArtifacts, rowsOf } from "./rules"
import { agentAvatarMenu, headerMenu, listItemMenu, newMenu, trashItemMenu } from "../../artifacts/shell/menus"

const NOW = new Date(2026, 11, 6, 15).getTime()
const art = (id: string, over: Partial<ArtifactMeta> = {}): ArtifactMeta => ({
  id, kind: "document", title: id, excerpt: "", ownerType: "person", ownerId: "p1", chatId: null, projectId: null, source: "own", currentVersion: 1, trashedAt: null, hasThumb: false, access: "edit", createdAt: NOW, updatedAt: NOW, ...over
})

test("html and diagram count under the file chip, and the owner filter narrows the counts", () => {
  const items = [art("a"), art("b", { kind: "html" }), art("c", { kind: "diagram", ownerType: "agent" }), art("d", { kind: "sheet", ownerType: "agent" })]
  expect(chipCounts(items, "all")).toMatchObject({ document: 1, sheet: 1, file: 2, board: 0 })
  expect(chipCounts(items, "agents")).toMatchObject({ document: 0, sheet: 1, file: 1 })
  expect(filterArtifacts(items, { chip: "file", owner: "all" }).map((a) => a.id)).toEqual(["b", "c"])
  expect(filterArtifacts(items, { chip: null, owner: "people" }).map((a) => a.id)).toEqual(["a", "b"])
})

test("rows are a heading then its items, newest group first", () => {
  const rows = rowsOf([art("new"), art("old", { updatedAt: NOW - 40 * 86_400_000 })], NOW)
  expect(rows.map((r) => (r.type === "heading" ? r.key : r.artifact.id))).toEqual(["today", "new", "older", "old"])
})

const last = (entries: ReturnType<typeof listItemMenu>) => entries[entries.length - 1]!

test("destructive rows come last and are disabled for a viewer", () => {
  for (const menu of [listItemMenu, trashItemMenu, headerMenu]) {
    expect(last(menu(art("x")))).toMatchObject({ type: "item", danger: true, disabled: false })
    expect(last(menu(art("x", { access: "view" })))).toMatchObject({ danger: true, disabled: true })
  }
})

test("the New menu offers the three editable kinds, then upload", () => {
  expect(newMenu().flatMap((e) => (e.type === "item" ? [e.id] : []))).toEqual(["new:document", "new:sheet", "new:board", "upload"])
  expect(agentAvatarMenu([{ id: "a1", name: "Rita" }])).toEqual([expect.objectContaining({ id: "agent:a1" })])
})
