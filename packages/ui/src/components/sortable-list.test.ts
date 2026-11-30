import { expect, test } from "bun:test"
import { reorderKeys } from "./sortable-list.tsx"

test("a drop puts the moved keys before or after the target, in their order", () => {
  const order = ["a", "b", "c", "d"]
  expect(reorderKeys(order, ["d"], "b", "before")).toEqual(["a", "d", "b", "c"])
  expect(reorderKeys(order, ["a"], "c", "after")).toEqual(["b", "c", "a", "d"])
  expect(reorderKeys(order, ["a", "b"], "d", "after")).toEqual(["c", "d", "a", "b"])
  expect(reorderKeys(order, ["a"], "gone", "before")).toEqual(order)
})
