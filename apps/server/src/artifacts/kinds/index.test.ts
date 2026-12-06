import { describe, expect, test } from "bun:test"
import { EDITABLE_KINDS } from "@zorel/contracts/artifacts"
import { KIND_ADAPTERS } from "./index.ts"

describe("KIND_ADAPTERS", () => {
  test("every editable kind has an adapter that names its own kind", () => {
    for (const kind of EDITABLE_KINDS) expect(KIND_ADAPTERS[kind].kind).toBe(kind)
  })
  test("no adapter for a kind that is not editable", () => {
    expect(Object.keys(KIND_ADAPTERS).sort()).toEqual([...EDITABLE_KINDS].sort())
  })
})
