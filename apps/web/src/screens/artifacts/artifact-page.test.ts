import { expect, test } from "vitest"
import { focusOfSearch } from "./artifact-page"

test("the route's query becomes the focus; no target means no focus", () => {
  expect(focusOfSearch(new URLSearchParams("item=n1&other=1"))).toEqual({ item: "n1" })
  expect(focusOfSearch(new URLSearchParams("page=p2&block=b3"))).toEqual({ page: "p2", block: "b3" })
  expect(focusOfSearch(new URLSearchParams(""))).toBeUndefined()
})
