import { expect, test } from "bun:test"
import { mergeMcpEnv } from "./secrets.ts"

test("editing a connector's secrets keeps the stored value for an empty name, replaces a filled one, and deletes a name left out", () => {
  const stored = { Authorization: "Bearer old", TEAM: "a" }
  expect(mergeMcpEnv(stored, { Authorization: "" })).toEqual({ Authorization: "Bearer old" }) // kept; TEAM left out, so deleted
  expect(mergeMcpEnv(stored, { Authorization: "Bearer new", TEAM: "a" })).toEqual({ Authorization: "Bearer new", TEAM: "a" }) // replaced
  expect(mergeMcpEnv(stored, { NEW: "" })).toEqual({}) // "" for a name never stored has nothing to keep
  expect(mergeMcpEnv({}, {})).toEqual({}) // clearing every secret
})
