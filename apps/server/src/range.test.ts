import { expect, test } from "bun:test"
import { parseRange } from "./range.ts"

test("Range header table", () => {
  const cases: Array<[string | null | undefined, number, ReturnType<typeof parseRange>]> = [
    [undefined, 100, undefined],
    ["bytes=0-9", 100, { start: 0, end: 9 }],
    ["bytes=10-", 100, { start: 10, end: 99 }],
    ["bytes=-10", 100, { start: 90, end: 99 }],
    ["bytes=-500", 100, { start: 0, end: 99 }],
    ["bytes=90-500", 100, { start: 90, end: 99 }],
    ["bytes=100-", 100, "unsatisfiable"],
    ["bytes=5-2", 100, "unsatisfiable"],
    ["bytes=-0", 100, "unsatisfiable"],
    ["bytes=0-0", 0, "unsatisfiable"],
    ["bytes=0-1,5-6", 100, undefined], // multi-range: the whole file
    ["bytes=-", 100, undefined],
    ["items=0-1", 100, undefined]
  ]
  for (const [header, size, want] of cases) expect(parseRange(header, size)).toEqual(want)
})
