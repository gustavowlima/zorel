import { expect, test } from "vitest"
import { between, filesNamed, followed, goneWith, lineRange, movable, treeOf, visibleRows } from "./files-tree"

const f = (path: string, status: "added" | "modified" | "deleted" | null = null) => ({ path, status })

test("files become a tree with folders first and changes marked up", () => {
  const tree = treeOf([f("b.ts"), f("src/a.ts", "added"), f("src/lib/x.ts"), f("a.md")])
  expect(tree.map((n) => n.name)).toEqual(["src", "a.md", "b.ts"])
  expect(tree[0]?.status).toBe("modified") // holds a change
  expect(tree[0]?.children?.map((n) => n.path)).toEqual(["src/lib", "src/a.ts"])
})

test("a search names files by name first, then by folder", () => {
  const files = [f("order/a.ts"), f("src/reorder.ts"), f("src/order.ts"), f("z.md")]
  expect(filesNamed(files, " Order ").map((each) => each.path)).toEqual(["src/order.ts", "src/reorder.ts", "order/a.ts"])
  expect(filesNamed(files, "src/ord").map((each) => each.path)).toEqual(["src/order.ts"])
  expect(filesNamed(files, "  ")).toEqual([])
})

test("the keys walk the rows shown and a pick spans them", () => {
  const tree = treeOf([f("src/a.ts"), f("src/lib/x.ts"), f("z.md")])
  expect(visibleRows(tree, new Set()).map((r) => r.path)).toEqual(["src", "z.md"])
  const rows = visibleRows(tree, new Set(["src", "src/lib"]))
  expect(rows.map((r) => r.path)).toEqual(["src", "src/lib", "src/lib/x.ts", "src/a.ts", "z.md"])
  expect(between(rows, "src/lib/x.ts", "z.md")).toEqual(["src/lib/x.ts", "src/a.ts", "z.md"])
  expect(between(rows, "z.md", "src")).toHaveLength(5)
})

test("a drop never moves a folder into itself or a row where it already is", () => {
  expect(movable("src", ["src", "a.ts", "src/b.ts", "lib"])).toEqual(["a.ts", "lib"])
  expect(movable("", ["src/a.ts", "b.ts"])).toEqual(["src/a.ts"])
  expect(movable("src/lib", ["src"])).toEqual([])
})

test("a rename or delete reaches the tabs inside a folder", () => {
  expect(followed("src/a.ts", "src", "lib")).toBe("lib/a.ts")
  expect(followed("src2/a.ts", "src", "lib")).toBe("src2/a.ts")
  expect(followed("src", "src", "lib")).toBe("lib")
  expect(goneWith("src/a.ts", ["src"])).toBe(true)
  expect(goneWith("src2/a.ts", ["src"])).toBe(false)
})

test("a match is found by line and byte column", () => {
  const text = "one\nté foo\nthree"
  const at = (line: number, a: number, b: number) => lineRange(text, line, a, b)
  expect(text.slice(...at(2, 4, 7))).toBe("foo")
  expect(text.slice(...at(1, 0, 3))).toBe("one")
  // Past the line's end the range stops at the line; a column inside a character backs off to its start.
  expect(text.slice(...at(3, 2, 99))).toBe("ree")
  expect(at(2, 2, 3)).toEqual([5, 6])
  expect(at(9, 0, 1)).toEqual([text.length, text.length])
})
