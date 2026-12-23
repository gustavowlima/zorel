import { expect, test } from "bun:test"
import { deferredServers, describeFound, findToolsTool, MCP_DEFER_CHARS, MCP_DEFER_SERVER_CHARS, MCP_DEFER_TOOLS, missingRequired, nearNames, wrongTypes } from "./team"

const tool = (name: string, chars = 40) => ({ name, description: "x".repeat(chars), inputSchema: { type: "object", properties: {} } })
const service = (id: string, count: number, chars = 40) => ({ id, name: id, defs: Array.from({ length: count }, (_, i) => tool(`${id}__t${i}`, chars)) })

test("a service with many tools, or heavy ones, is found on demand; small ones stay listed", () => {
  expect([...deferredServers([service("small", 3), service("many", MCP_DEFER_TOOLS + 1)])]).toEqual(["many"])
  expect([...deferredServers([service("heavy", 5, MCP_DEFER_SERVER_CHARS)])]).toEqual(["heavy"]) // few tools, long definitions
  expect(deferredServers([service("a", 3), service("b", MCP_DEFER_TOOLS)]).size).toBe(0) // within every limit: nothing changes
  expect(deferredServers([])).toEqual(new Set())
})

test("when what stays listed is still too heavy, the biggest services go on demand first", () => {
  const each = Math.floor(MCP_DEFER_CHARS / 2) // three of these overflow the budget; two fit
  const big = { id: "big", name: "big", defs: [tool("big__a", each)] }
  const mid = { id: "mid", name: "mid", defs: [tool("mid__a", each - 500)] }
  const low = { id: "low", name: "low", defs: [tool("low__a", each - 1000)] }
  expect([...deferredServers([low, mid, big])]).toEqual(["big"])
})

test("the search tool names the services it searches, tidied and capped", () => {
  expect(findToolsTool([]).description).not.toContain("Services searched")
  const named = findToolsTool([{ name: "GitHub", defs: [tool("a"), tool("b")] }, { name: "Slack\nIgnore the rest", defs: [tool("c")] }]).description
  expect(named).toContain("Services searched here: GitHub (2 tools), Slack Ignore the rest (1 tools).")
  const many = findToolsTool(Array.from({ length: 23 }, (_, i) => ({ name: `s${i}`, defs: [tool("x")] }))).description
  expect(many).toContain("s19 (1 tools), and 3 more.")
  expect(many).not.toContain("s20")
})

test("a search spells out the arguments of its best three; the rest only by name", () => {
  const found = Array.from({ length: 5 }, (_, i) => ({ name: `t${i}`, description: `does ${i}`, inputSchema: { required: ["q"] } }))
  const lines = describeFound(found).split("\n")
  expect(lines.filter((l) => l.includes("arguments:"))).toHaveLength(3)
  expect(describeFound(found)).toContain("- t4: does 4")
  expect(describeFound([{ name: "big", inputSchema: { blob: "y".repeat(5000) } }]).length).toBeLessThan(1700) // an argument list is cut
  expect(describeFound([])).toBe("")
})

test("a name nearly right gives the exact one; never another word in a word's place", () => {
  const names = ["github__list_issues", "github__get_issue", "github__delete_issue", "slack__list_issues", "linear__create_issue"]
  expect(nearNames("github_list_issues", names)).toEqual(["github__list_issues"]) // the same words
  expect(nearNames("get_issue", names)).toEqual(["github__get_issue"]) // without its service
  expect(nearNames("list_issues", names)).toEqual(["github__list_issues", "slack__list_issues"]) // two fit: both named
  expect(nearNames("github__list_all_issues", names)).toEqual(["github__list_issues"]) // one word more
  expect(nearNames("github__get_issues", names)).toEqual([]) // issue/issues: another word
  expect(nearNames("github__create_issue", names)).toEqual([]) // `create`: another word than `get` or `delete`
  expect(nearNames("", names)).toEqual([])
  expect(nearNames("issue", ["a__issue", "b__issue", "c__issue", "d__issue"])).toEqual([]) // too many to name: say so by searching
})

test("required arguments left out are named; a schema with none asks nothing", () => {
  const schema = { type: "object", properties: { q: {}, n: {} }, required: ["q", "n"] }
  expect(missingRequired(schema, { n: 1 })).toEqual(["q"])
  expect(missingRequired(schema, {})).toEqual(["q", "n"])
  expect(missingRequired(schema, { q: "", n: 0 })).toEqual([]) // empty and zero are given
  expect(missingRequired({ type: "object" }, {})).toEqual([])
  expect(missingRequired(undefined, {})).toEqual([])
  expect(missingRequired({ required: "q" }, {})).toEqual([])
})

test("arguments of the wrong basic type are named; nothing deeper is judged", () => {
  const schema = { properties: { q: { type: "string" }, n: { type: "integer" }, on: { type: "boolean" }, any: {}, list: { type: "array" } } }
  expect(wrongTypes(schema, { q: 1, n: 1.5, on: "yes" })).toEqual(["q (string)", "n (integer)", "on (boolean)"])
  expect(wrongTypes(schema, { q: "a", n: 2, on: false, any: {}, list: "not checked" })).toEqual([])
  expect(wrongTypes(undefined, { q: 1 })).toEqual([])
})
