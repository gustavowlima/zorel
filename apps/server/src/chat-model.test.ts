import { expect, test } from "bun:test"
import { answerSetting, pinnedAfter } from "./chat-model.ts"

const chat = { model: "chat/m", accountId: "acc-chat", effort: "high" as const, modelPinned: false }
const agent = { model: "agent/m", accountId: null, effort: "low" as const }

test("automatic: each agent answers with its own model, account and effort", () => {
  expect(answerSetting(chat, agent)).toEqual({ model: "agent/m", accountId: null, effort: "low" })
})

test("pinned: every agent answers with the chat's model, account and effort", () => {
  expect(answerSetting({ ...chat, modelPinned: true }, agent)).toEqual({ model: "chat/m", accountId: "acc-chat", effort: "high" })
})

test("no agent: the chat's own setting answers", () => {
  expect(answerSetting(chat, chat)).toEqual({ model: "chat/m", accountId: "acc-chat", effort: "high" })
})

test("a PATCH that picks a model or an account pins the chat; one that doesn't leaves it", () => {
  expect(pinnedAfter({ model: "x/y" })).toBe(true)
  expect(pinnedAfter({ model: "x/y", accountId: null })).toBe(true)
  expect(pinnedAfter({ accountId: "work" })).toBe(true)
  expect(pinnedAfter({ title: "t" } as Record<string, unknown>)).toBeUndefined()
})

test("effort alone never pins: changing it on an automatic chat leaves every agent on its own model", () => {
  expect(pinnedAfter({ effort: "max" } as Record<string, unknown>)).toBeUndefined()
  expect(pinnedAfter({ effort: null } as Record<string, unknown>)).toBeUndefined()
})

test("'Automatic' is modelPinned: false, and an explicit flag wins over the fields it comes with", () => {
  expect(pinnedAfter({ modelPinned: false })).toBe(false)
  expect(pinnedAfter({ modelPinned: false, model: "x/y" })).toBe(false)
  expect(pinnedAfter({ modelPinned: true })).toBe(true)
})
