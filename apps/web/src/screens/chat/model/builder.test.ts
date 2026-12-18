import { expect, test } from "vitest"
import { factsOf, overrideOf, overridesOf } from "./builder"

const perms = { web: true, browser: false, grants: { files: "read" }, always: [] } as never
const draft = { model: "claude-cli/sonnet", access: "workspace", permissions: perms } as const

test("an unedited agent sends an empty override, an edited one only what changed", () => {
  expect(overrideOf(undefined)).toEqual({})
  expect(overrideOf({ access: "full" })).toEqual({ access: "full" })
  expect(overrideOf({ model: { model: "claude-cli/opus", accountId: "acc", effort: "high", pinned: true } })).toEqual({ model: "claude-cli/opus", accountId: "acc", effort: "high" })
})

test("Create sends one override per proposed agent, in order", () => {
  expect(overridesOf(3, [undefined, { access: "ask" }])).toEqual([{}, { access: "ask" }, {}])
})

test("the card counts what an edit left: the permissions, else the proposal's", () => {
  expect(factsOf(draft, undefined, []).powers).toBe(2)
  expect(factsOf(draft, { permissions: { web: false, browser: false, grants: {}, always: [] } as never }, []).powers).toBe(0)
  expect(factsOf(draft, { access: "full" }, []).access).toBe("full")
})
