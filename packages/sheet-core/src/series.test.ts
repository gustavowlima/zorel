import { expect, test } from "bun:test"
import { extendSeries } from "./series.ts"

test.each([
  [[1, 2], 3, false, [3, 4, 5]],
  [[10, 20, 30], 2, false, [40, 50]],
  [[5, 3], 3, false, [1, -1, -3]],
  [[3, 4], 3, true, [2, 1, 0]],
  [[0.1, 0.2], 2, false, [0.3, 0.4]],
  [[7, 7], 2, false, [7, 7]]
])("series %j x%d back=%s", (values, n, back, want) => expect(extendSeries(values, n, back)).toEqual(want))

test.each([[[1]], [[1, 2, 4]], [[1, "2"]], [[1, undefined]], [[1, null]], [[]]] as const)("not a series %j", (values) => expect(extendSeries(values, 3)).toBeNull())
