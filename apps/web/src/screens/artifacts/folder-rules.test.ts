import { expect, test } from "vitest"
import type { ArtifactFolder } from "@zorel/client"
import { EngineError } from "@zorel/client"
import { childrenOf, folderErrorKey, widensOf, isArtifactDrag, ARTIFACT_DRAG, pathOf, pickerRows, showsFolders } from "./folder-rules"

const f = (id: string, parentId: string | null, access: ArtifactFolder["access"] = "edit"): ArtifactFolder => ({ id, name: id, parentId, createdBy: "p1", canManage: true, access, createdAt: 1, updatedAt: 1 })
// a > b > c ; a > d ; e
const tree = [f("a", null), f("b", "a"), f("c", "b"), f("d", "a"), f("e", null)]

test("children and the way up", () => {
  expect(childrenOf(tree, "a").map((x) => x.id)).toEqual(["b", "d"])
  expect(childrenOf(tree, null).map((x) => x.id)).toEqual(["a", "e"])
  expect(pathOf(tree, "c")!.map((x) => x.id)).toEqual(["a", "b", "c"])
  expect(pathOf(tree, "gone")).toBeUndefined()
  expect(pathOf([f("x", "missing")], "x")).toBeUndefined() // a parent that is not visible breaks the way up
})

test("picker rows walk the tree in order with depth, and disable the current place", () => {
  const rows = pickerRows(tree, { kind: "artifact" }, "b")
  expect(rows.map((r) => [r.folder.id, r.depth, r.disabled])).toEqual([["a", 1, false], ["b", 2, true], ["c", 3, false], ["d", 2, false], ["e", 1, false]])
})

test("moving a folder disables itself, its subtree and what would go too deep", () => {
  const rows = pickerRows(tree, { kind: "folder", id: "b" }, "a")
  const off = rows.filter((r) => r.disabled).map((r) => r.folder.id)
  expect(off).toEqual(["a", "b", "c"]) // a is where it is; b and c are its own subtree
  const deep = Array.from({ length: 8 }, (_, i) => f(`n${i}`, i === 0 ? null : `n${i - 1}`))
  const tight = pickerRows([...deep, f("x", null)], { kind: "folder", id: "x" }, null)
  expect(tight.find((r) => r.folder.id === "n7")!.disabled).toBe(true) // x would be the 9th level
  expect(tight.find((r) => r.folder.id === "n6")!.disabled).toBe(false)
})

test("engine error tags become sentence keys; others stay generic", () => {
  expect(folderErrorKey(new Error('{"_tag":"folder.name_taken"}'))).toBe("errNameTaken")
  expect(folderErrorKey(Object.assign(new Error("x"), { name: "folder.cycle" }))).toBe("errCycle")
  expect(folderErrorKey(new Error("boom"))).toBeUndefined()
})

test("the drag type and when folders are shown", () => {
  expect(isArtifactDrag([ARTIFACT_DRAG])).toBe(true)
  expect(isArtifactDrag(["Files"])).toBe(false)
  const base = { q: "", trashed: false, chip: null, owner: "all", owned: false }
  expect(showsFolders(base)).toBe(true)
  for (const off of [{ q: " x" }, { trashed: true }, { chip: "sheet" }, { owner: "people" }, { owned: true }]) expect(showsFolders({ ...base, ...off })).toBe(false)
})

test("a folder the person cannot file in (view, or restricted) is not a target", () => {
  const rows = pickerRows([f("a", null, "view"), f("b", "a", "edit"), f("c", null, "none")], { kind: "artifact" }, null)
  expect(rows.map((r) => [r.folder.id, r.disabled])).toEqual([["a", true], ["b", false], ["c", true]])
})

test("a refusal for widening carries who gains; other failures do not", () => {
  const gains = [{ subject: "workspace", level: "view" }]
  expect(widensOf(new EngineError("x", { _tag: "folder.widens", gains }))).toEqual(gains)
  expect(widensOf(new EngineError("x", { _tag: "folder.cycle" }))).toBeUndefined()
  expect(widensOf(new Error("boom"))).toBeUndefined()
})
