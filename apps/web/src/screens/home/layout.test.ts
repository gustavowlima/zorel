import { expect, test } from "vitest"
import { move, orderOf, visible } from "./layout"

test("orderOf drops unknown ids and appends the missing blocks", () => {
  expect(orderOf(["start", "x", "brief"])).toEqual(["start", "brief", "needsYou", "working", "resume"])
  expect(orderOf([])).toEqual(["needsYou", "working", "brief", "resume", "start"])
})

test("move swaps one place and stops at the ends", () => {
  const o = orderOf([])
  expect(move(o, "brief", -1).slice(0, 3)).toEqual(["needsYou", "brief", "working"])
  expect(move(o, "needsYou", -1)).toEqual(o)
  expect(move(o, "start", 1)).toEqual(o)
})

test("visible hides the hidden ones", () => {
  expect(visible(["start"], ["working", "brief"])).toEqual(["start", "needsYou", "resume"])
})
