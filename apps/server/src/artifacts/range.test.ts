import { expect, test } from "bun:test"
import { parseRange, type RangeResult } from "./range.ts"

const part = (start: number, end: number): RangeResult => ({ kind: "partial", start, end })
const FULL: RangeResult = { kind: "full" }
const NO: RangeResult = { kind: "unsatisfiable" }

test("Range header table (size 10)", () => {
  const table: ReadonlyArray<[string | null | undefined, RangeResult]> = [
    [undefined, FULL], [null, FULL], ["", FULL],
    ["bytes=0-3", part(0, 3)], ["bytes=2-", part(2, 9)], ["bytes=-4", part(6, 9)],
    ["bytes=5-100", part(5, 9)], ["bytes=-100", part(0, 9)], ["bytes=9-9", part(9, 9)],
    ["bytes=10-", NO], ["bytes=10-20", NO], ["bytes=-0", NO],
    ["bytes=5-2", FULL], ["bytes=-", FULL], ["bytes=0-1,3-4", FULL], ["items=0-1", FULL], ["bytes=a-b", FULL], ["bytes=1.5-3", FULL]
  ]
  for (const [header, want] of table) expect(parseRange(header, 10)).toEqual(want)
})

test("an empty object has no satisfiable range", () => {
  expect(parseRange("bytes=0-", 0)).toEqual(NO)
  expect(parseRange("bytes=-1", 0)).toEqual(NO)
  expect(parseRange(undefined, 0)).toEqual(FULL)
})
