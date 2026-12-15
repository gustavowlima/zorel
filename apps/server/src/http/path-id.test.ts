import { expect, test } from "bun:test"
import { pathId } from "./path-id.ts"

const req = (url: string) => ({ url }) as never

test("reads ids from the canonical path, not the raw one", () => {
  expect(pathId(req("/api/devices/abc/pair?x=/y"), -2)).toBe("abc")
  expect(pathId(req("/api/team/members/u%201"), -1)).toBe("u 1")
  expect(pathId(req("/api/team/members/a%2Fb"), -1)).toBe("a%2Fb") // an escaped slash never adds a segment
  expect(pathId(req("/api/team/projects/p1/members"), 4)).toBe("p1")
  expect(pathId(req("/api/team/members/..%2f"), -1)).toBe("..%2f")
  expect(pathId(req("/api/team/../x"), -1)).toBe("") // a target the router would not read the same way: no id
})
