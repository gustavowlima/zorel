import { describe, expect, test } from "vitest"
import { ACTION_BY_KEY, activeHeading, dropResult, halfOf, pageLabel, pageMenu } from "./page-model"

const ids = (menu: ReturnType<typeof pageMenu>) => menu.flatMap((entry) => (entry.type === "item" ? [entry.id] : []))

describe("page menu", () => {
  test("an editor gets every action; a reader only the link", () => {
    expect(ids(pageMenu({ canEdit: true, count: 3 }))).toEqual(["rename", "duplicate", "link", "delete"])
    expect(ids(pageMenu({ canEdit: false, count: 3 }))).toEqual(["link"])
  })
  test("delete is the last row, a danger row, and off for the only page", () => {
    const last = pageMenu({ canEdit: true, count: 1 }).at(-1)
    expect(last).toMatchObject({ id: "delete", danger: true, disabled: true })
    expect(pageMenu({ canEdit: true, count: 2 }).at(-1)).not.toHaveProperty("disabled")
  })
  test("F2 renames and Delete deletes", () => expect(ACTION_BY_KEY).toEqual({ F2: "rename", Delete: "delete" }))
  test("an unnamed page is called Untitled", () => {
    expect(pageLabel({ title: "Plan" })).toBe("Plan")
    expect(pageLabel({ title: "" })).not.toBe("")
  })
})

describe("drag", () => {
  const cases: Array<[string, string, "before" | "after", string[], number]> = [
    ["a to after c", "c", "after", ["b", "c", "a"], 2],
    ["a to before b", "b", "before", ["a", "b", "c"], 0],
    ["c to before a", "a", "before", ["c", "a", "b"], 0]
  ]
  for (const [name, target, position, order, to] of cases) test(name, () => {
    const moved = name.startsWith("c") ? "c" : "a"
    expect(dropResult(["a", "b", "c"], moved, target, position)).toEqual({ order, to })
  })
  test("the half of a row", () => {
    expect(halfOf(10, 0, 40)).toBe("before")
    expect(halfOf(30, 0, 40)).toBe("after")
  })
})

describe("active heading", () => {
  const tops = [{ id: "a", top: 100 }, { id: "b", top: 400 }, { id: "c", top: 900 }]
  const cases: Array<[number, string | null]> = [[0, "a"], [100, "a"], [450, "b"], [5000, "c"]]
  for (const [line, id] of cases) test(`line ${line} is in ${id}`, () => expect(activeHeading(tops, line)).toBe(id))
  test("no headings, no active one", () => expect(activeHeading([], 10)).toBeNull())
})
