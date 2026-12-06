import { expect, test } from "bun:test"
import { sheetPreview } from "./preview.ts"

test("the preview is the first tab's cached values as text; foreign bytes give null", () => {
  const file = JSON.stringify({ values: { tabs: [{ name: "T", rows: [["a", 1, null]] }] } })
  expect(sheetPreview(file)).toEqual({ tab: "T", rows: [["a", "1", ""]] })
  expect(sheetPreview("nope")).toBeNull()
  expect(sheetPreview("{}")).toBeNull()
})
