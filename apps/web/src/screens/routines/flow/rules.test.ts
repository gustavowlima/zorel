import { describe, expect, test } from "vitest"
import { scheduleWords } from "./kinds"
import { argProblems, completions, fieldHint, fieldProblemOf, listToolFor, pathsFromSample, pathsFromSchema, spotAt, textFieldOf } from "./rules"

const argsSchema = {
  properties: { channel: { type: "string", enum: ["alpha", "beta"] }, count: { type: "integer", description: "How many" } },
  required: ["channel"]
}

describe("flow rules", () => {
  test("a schedule reads in words, every N hours too; another shape is left to the cron", () => {
    expect(scheduleWords("0 */3 * * *")).toBe("Every 3 hours")
    expect(scheduleWords("30 18 * * *")).toMatch(/18:30$/)
    expect(scheduleWords("0 9 1 * *")).toBeUndefined()
  })

  test("a step's fields come from its schema or its last test", () => {
    const schema = { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { id: {}, title: {} } } }, next: { type: "string" } } }
    expect(pathsFromSchema(schema)).toEqual(["items", "items.0", "items.0.id", "items.0.title", "next"])
    expect(pathsFromSample([{ id: "ISS-1", author: { name: "Ana", team: { id: 3 } } }])).toEqual(["0", "0.id", "0.author", "0.author.name", "0.author.team"])
    expect(pathsFromSample("text")).toEqual([])
  })

  test("an id field finds the tool that lists its things", () => {
    const tools = [
      { name: "get_channel", cls: "read" }, { name: "listChannels", cls: "read" }, { name: "post_message", cls: "write" },
      { name: "search_users", cls: "read" }, { name: "list_categories", cls: "read" }
    ]
    expect(listToolFor("channel_id", tools)).toBe("listChannels")
    expect(listToolFor("userId", tools)).toBe("search_users")
    expect(listToolFor("category-ID", tools)).toBe("list_categories")
    expect(listToolFor("message_id", tools)).toBeUndefined()
    expect(listToolFor("id", tools)).toBeUndefined()
    expect(listToolFor("channel", tools)).toBeUndefined()
  })

  test("JSON args are checked as the form checks them", () => {
    const schema = {
      type: "object", required: ["project"],
      properties: { project: { type: "string" }, state: { type: "string", enum: ["todo", "done"] }, limit: { type: "integer", minimum: 1, maximum: 50 }, ratio: { type: "number" } }
    }
    expect(argProblems(schema, [])).toEqual([{ kind: "notObject" }])
    expect(argProblems(schema, { project: "Z", ratio: 2 })).toEqual([])
    expect(argProblems(schema, {})).toEqual([{ kind: "missing", field: "project" }])
    const wrong = argProblems(schema, { project: 1, state: "x", limit: 0, nope: true })
    expect(wrong).toContainEqual({ kind: "wrongType", field: "project", type: "string" })
    expect(wrong).toContainEqual({ kind: "oneOf", field: "state", values: '"todo", "done"' })
    expect(wrong).toContainEqual({ kind: "min", field: "limit", n: 1 })
    expect(wrong).toContainEqual({ kind: "unknown", field: "nope" })
    expect(argProblems(schema, { project: "Z", limit: 2.5 })).toEqual([{ kind: "wrongType", field: "limit", type: "integer" }])
    const limit = schema.properties.limit
    expect(fieldProblemOf("limit", limit, true, undefined)).toEqual({ kind: "required" })
    expect(fieldProblemOf("limit", limit, false, undefined)).toBeUndefined()
    expect(fieldProblemOf("limit", limit, false, 51)).toEqual({ kind: "max", field: "limit", n: 50 })
    expect(argProblems(schema, { project: { $from: "trigger" } })).toEqual([])
  })

  test("the caret is in a key or a value as it is typed", () => {
    const typed = (text: string) => spotAt(text, text.length)
    expect(typed('{"ch')).toEqual({ kind: "key", typed: "ch" })
    expect(typed('{"channel": "al')).toEqual({ kind: "value", key: "channel", typed: "al" })
    expect(typed('{"channel": "alpha", "')).toEqual({ kind: "key", typed: "" })
    expect(typed('{"count": 3')).toEqual({ kind: "outside" })
    expect(typed('{"channel"')).toEqual({ kind: "outside" })
    expect(spotAt('{"ch"', 4)).toEqual({ kind: "key", typed: "ch" })
  })

  test("a key completes to a field the object does not use yet, a value to its choices", () => {
    const keys = (text: string) => completions(argsSchema, text, text.length)
    expect(keys('{"')).toEqual([{ label: "channel", insert: 'channel": ' }, { label: "count", insert: 'count": ' }])
    expect(keys('{"ch')).toEqual([{ label: "channel", insert: 'annel": ' }])
    expect(keys('{"count": 1, "')).toEqual([{ label: "channel", insert: 'channel": ' }])
    expect(keys('{"channel": "al')).toEqual([{ label: "alpha", insert: 'pha"' }])
    expect(completions(argsSchema, '{"count": 1', 11)).toEqual([])
  })

  test("the field at the caret says its type, whether it is required and its description", () => {
    expect(fieldHint(argsSchema, "count")).toBe("integer · How many")
    expect(fieldHint(argsSchema, "channel")?.startsWith("string · ")).toBe(true)
    expect(fieldHint(argsSchema, "missing")).toBeUndefined()
  })

  test("a write tool's message field is the one required text named like one", () => {
    expect(textFieldOf({ required: ["channel", "text"], properties: { channel: { type: "string" }, text: { type: "string" } } })).toBe("text")
    expect(textFieldOf({ required: ["text", "body"], properties: { text: { type: "string" }, body: { type: "string" } } })).toBeUndefined()
  })
})
