import { describe, expect, test } from "vitest"
import { canCreate, matching, pickRows, stepRow } from "./options"

const options = [{ id: "a", label: "To do", color: "gray" }, { id: "b", label: "In progress", color: "blue" }, { id: "c", label: "Done", color: "green" }]

describe("picking an option", () => {
  test("a search keeps the options that hold the text, in order", () => {
    expect(matching(options, "o").map((o) => o.id)).toEqual(["a", "b", "c"])
    expect(matching(options, " PROG ").map((o) => o.id)).toEqual(["b"])
    expect(matching(options, "").length).toBe(3)
  })
  test("create is offered for new text only, ignoring case and edge spaces", () => {
    expect(canCreate(options, "Blocked")).toBe(true)
    expect(canCreate(options, "  done ")).toBe(false)
    expect(canCreate(options, "   ")).toBe(false)
  })
  test("rows are the matches, then the create row", () => {
    expect(pickRows(options, "Blo")).toEqual([{ kind: "create", label: "Blo" }])
    expect(pickRows(options, "Done").map((r) => r.kind)).toEqual(["option"])
    expect(pickRows(options, "do").map((r) => r.kind)).toEqual(["option", "option", "create"])
  })
  test("arrows stop at both ends", () => {
    expect(stepRow(0, "ArrowUp", 3)).toBe(0)
    expect(stepRow(2, "ArrowDown", 3)).toBe(2)
    expect(stepRow(1, "ArrowDown", 3)).toBe(2)
  })
})
