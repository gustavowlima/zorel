import { describe, expect, test, vi } from "vitest"
import { buttonRow, foldable, menuRows, split, type FoldGroup } from "./dock-overflow"

const press = vi.fn()
const groups: FoldGroup[] = [
  { id: "a", rows: [buttonRow({ id: "bold", label: "Bold", pressed: true, shortcut: "⌘B", onPress: press })] },
  { id: "b", foldRank: 2, rows: [buttonRow({ id: "italic", label: "Italic", onPress: press }), ...menuRows("Functions", [{ type: "row", id: "sum", label: "Sum", onPress: press }])] },
  { id: "c", foldRank: 1, rows: menuRows("Colors", undefined) }
]

describe("overflow", () => {
  test("a button is a checked row, a dropdown a section of its rows, a panel nothing", () => {
    expect(groups[0]!.rows).toMatchObject([{ type: "row", label: "Bold", checked: true, shortcut: "⌘B" }])
    expect(groups[1]!.rows.map((r) => r.type)).toEqual(["row", "section", "row"])
    expect(groups[2]!.rows).toEqual([])
  })
  test("only groups with a rank fold, lowest rank first, and their rows come before the always-there rows", () => {
    expect(foldable(groups)).toBe(2)
    expect(split(groups, 0).rows).toEqual([])
    expect([...split(groups, 1).gone]).toEqual(["c"])
    const { gone, rows } = split(groups, 2, [{ type: "row", id: "x", label: "Extra", onPress: press }])
    expect([...gone].sort()).toEqual(["b", "c"])
    expect(rows.map((r) => r.type)).toEqual(["row", "section", "row", "separator", "row"])
  })
})
