import { describe, expect, test } from "bun:test"
import { MAX_FOLDER_DEPTH } from "@zorel/contracts/artifact-folders"
import { depthOf, fitsDepth, freeName, heightOf, nameTaken, visibleIds, wouldCycle, type FolderNode } from "./folder-tree.ts"

const f = (id: string, parentId: string | null, createdBy = "ana", name = id): FolderNode => ({ id, name, parentId, createdBy })
// a > b > c, and a lone d
const tree = [f("a", null), f("b", "a"), f("c", "b"), f("d", null)]

describe("folder tree", () => {
  test("depth and height", () => {
    expect([depthOf(tree, null), depthOf(tree, "a"), depthOf(tree, "c"), depthOf(tree, "d")]).toEqual([0, 1, 3, 1])
    expect([heightOf(tree, "a"), heightOf(tree, "b"), heightOf(tree, "c")]).toEqual([3, 2, 1])
  })
  test("cycles: under itself or under its own subtree", () => {
    expect(wouldCycle(tree, "a", "a")).toBe(true)
    expect(wouldCycle(tree, "a", "c")).toBe(true)
    expect(wouldCycle(tree, "c", "a")).toBe(false)
    expect(wouldCycle(tree, "a", null)).toBe(false)
    expect(wouldCycle(tree, "d", "c")).toBe(false)
  })
  test("the depth cap counts the whole subtree", () => {
    const deep = Array.from({ length: MAX_FOLDER_DEPTH }, (_, i) => f(`n${i}`, i === 0 ? null : `n${i - 1}`))
    expect(depthOf(deep, `n${MAX_FOLDER_DEPTH - 1}`)).toBe(MAX_FOLDER_DEPTH)
    expect(fitsDepth(deep, null, `n${MAX_FOLDER_DEPTH - 1}`)).toBe(false) // a new folder under the deepest
    expect(fitsDepth(deep, null, `n${MAX_FOLDER_DEPTH - 2}`)).toBe(true)
    expect(fitsDepth([...deep, f("x", null)], "x", `n${MAX_FOLDER_DEPTH - 1}`)).toBe(false)
    expect(fitsDepth([...deep, f("x", null), f("y", "x")], "x", `n${MAX_FOLDER_DEPTH - 2}`)).toBe(false) // x has a child: 2 levels
    expect(fitsDepth(tree, "a", "d")).toBe(true)
  })
  test("sibling names ignore case and edge spaces, and only match under the same parent", () => {
    const all = [f("a", null, "ana", "Plans"), f("b", "a", "ana", "Q1")]
    expect(nameTaken(all, null, " plans ")).toBe(true)
    expect(nameTaken(all, "a", "plans")).toBe(false)
    expect(nameTaken(all, null, "PLANS", "a")).toBe(false) // renaming itself to a case change
  })
  test("freeName counts up and keeps within the limit", () => {
    expect(freeName(new Set(), "Plans")).toBe("Plans")
    expect(freeName(new Set(["plans"]), "Plans")).toBe("Plans (2)")
    expect(freeName(new Set(["plans", "plans (2)"]), "Plans")).toBe("Plans (3)")
    expect(freeName(new Set(["x".repeat(10)]), "x".repeat(10), 10)).toHaveLength(10)
  })
  test("visible: made by me, holding something I read, and every ancestor of those", () => {
    const all = [f("a", null, "bia"), f("b", "a", "bia"), f("c", "b", "bia"), f("m", null, "ana"), f("z", null, "bia")]
    expect([...visibleIds(all, "ana", new Set())].sort()).toEqual(["m"])
    expect([...visibleIds(all, "ana", new Set(["c"]))].sort()).toEqual(["a", "b", "c", "m"])
    expect([...visibleIds(all, null, new Set(["z"]))]).toEqual(["z"])
  })
})
