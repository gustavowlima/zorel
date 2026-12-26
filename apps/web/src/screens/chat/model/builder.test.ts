import { expect, test } from "vitest"
import { factsOf, fieldsOfProposal, overrideOf, type ProposedAgent } from "./builder"

const draft: ProposedAgent = { name: "Rex", title: "Reviewer", description: "Reviews code", instructions: "Review it.", model: "claude-cli/sonnet", access: "workspace", permissions: { web: true, browser: false, grants: { files: "write" }, always: ["x"] }, reason: "" }
const fields = fieldsOfProposal(draft)

test("an agent left as proposed sends an empty override, an edited one only what changed", () => {
  expect(overrideOf(draft, undefined)).toEqual({})
  expect(overrideOf(draft, fields)).toEqual({}) // opened and closed, or put back as it was
  expect(overrideOf(draft, { ...fields, name: " Rita ", access: "full" })).toEqual({ name: "Rita", access: "full" })
  expect(overrideOf(draft, { ...fields, model: "claude-cli/opus", effort: "high" })).toEqual({ model: "claude-cli/opus", effort: "high" })
})

test("edited tools go with the grants and the always-allowed ones the proposal had", () => {
  expect(overrideOf(draft, { ...fields, browser: true })).toEqual({ permissions: { web: true, browser: true, grants: { files: "write" }, always: ["x"] } })
})

test("the card counts the permissions its fields leave", () => {
  expect(factsOf(draft, fields, []).powers).toBe(2)
  expect(factsOf(draft, { ...fields, web: false, grants: {} }, []).powers).toBe(0)
  expect(factsOf(draft, { ...fields, access: "full" }, []).access).toBe("full")
})
