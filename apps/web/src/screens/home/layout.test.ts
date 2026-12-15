import { expect, test } from "vitest"
import { orderOf, visible } from "./layout"

test("orderOf drops unknown ids and appends the missing blocks", () => {
  expect(orderOf(["start", "x", "brief"])).toEqual(["start", "brief", "needsYou", "working", "tasks", "artifacts", "resume"])
  expect(orderOf([])).toEqual(["needsYou", "working", "tasks", "artifacts", "brief", "resume", "start"])
})

test("visible hides the hidden ones", () => {
  expect(visible(["start"], ["working", "brief"])).toEqual(["start", "needsYou", "tasks", "artifacts", "resume"])
})
