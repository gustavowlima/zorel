import { describe, expect, test } from "vitest"
import { firstTodo, missingPick, type Checklist } from "./draft"

const ready = (): Checklist => ({ adding: false, name: "Morning", agent: "a1", triggerOn: "schedule", past: false, pick: undefined, problem: null })

describe("new routine checklist", () => {
  test("names the first thing missing", () => {
    expect(firstTodo(ready())).toBeUndefined()
    expect(firstTodo({ ...ready(), adding: true })).toEqual({ kind: "destination" })
    expect(firstTodo({ ...ready(), name: "  " })).toEqual({ kind: "name" })
    expect(firstTodo({ ...ready(), agent: "" })).toEqual({ kind: "agent" })
    expect(firstTodo({ ...ready(), past: true })).toEqual({ kind: "past" })
    expect(firstTodo({ ...ready(), pick: "chat" })).toEqual({ kind: "pick", pick: "chat" })
  })

  test("a schedule without a day asks for a day and a field names its step", () => {
    expect(firstTodo({ ...ready(), problem: { node: "trigger", field: "cron", message: "cron" } })).toEqual({ kind: "pickDay" })
    expect(firstTodo({ ...ready(), triggerOn: "watch", problem: { node: "trigger", field: "serverId", message: "x" } })).toEqual({ kind: "step", node: "trigger", field: "serverId", message: "x" })
    expect(firstTodo({ ...ready(), problem: { node: "agent1", field: "prompt", message: "y" } })).toEqual({ kind: "step", node: "agent1", field: "prompt", message: "y" })
    expect(firstTodo({ ...ready(), problem: { message: "no trigger" } })).toEqual({ kind: "other", message: "no trigger" })
  })

  test("save waits for a page then a chat as the delivery asks", () => {
    expect(missingPick(["page"], null, "own", null)).toBe("page")
    expect(missingPick(["page"], "p1", "own", null)).toBeUndefined()
    expect(missingPick([], null, "chat", null)).toBe("chat")
    expect(missingPick([], null, "chat", "c1")).toBeUndefined()
    expect(missingPick(["page"], null, "chat", null)).toBe("page")
    expect(missingPick([], null, "chat", "")).toBe("chat")
  })
})
