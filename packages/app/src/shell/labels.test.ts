import { setLocale } from "@zorel/i18n"
import { expect, test } from "vitest"
import { chatDetail, chatTitle, modelName, statusLabel } from "./labels"
import type { Agent, Chat, ChatStatus } from "./types"

setLocale("en")
const agents = [{ id: "a", name: "Atlas" }, { id: "b", name: "Vera" }] as unknown as Agent[]
const chat = (ids: string[], model: string) => ({ id: "c", title: "c", agentIds: ids, model }) as unknown as Chat
const status = (over: Partial<ChatStatus>) => ({ chatId: "c", state: "idle", label: "", agentId: "a", updatedAt: 0, unread: false, ...over }) as unknown as ChatStatus

test("a chat tooltip names its agent and model", () => {
  expect(chatDetail(chat(["a"], "claude-cli/opus"), agents, [])).toBe("Atlas · Opus")
  expect(chatDetail(chat(["a", "b"], "claude-cli/opus"), agents, [])).toBe("Atlas +1 · Opus")
  expect(chatDetail(chat([], "claude-cli/opus"), agents, [])).toBe("Opus")
  expect(chatDetail(chat(["a"], ""), agents, [])).toBe("Atlas")
  expect(chatDetail(chat([], ""), agents, [])).toBeUndefined()
})

test("model names read from the id when the engine gave none", () => {
  expect(modelName("anthropic/claude-sonnet-5-5", [])).toBe("Sonnet 5.5")
  expect(modelName("claude-cli/sonnet", [])).toBe("Sonnet")
  expect(modelName("openai/gpt-x", [])).toBe("gpt-x")
  expect(modelName("x", [{ id: "x", name: "Named" } as never])).toBe("Named")
})

test("the default title shows in the person's language", () => {
  expect(chatTitle({ title: "New chat" })).toBe("New chat")
  expect(chatTitle({ title: "Plan" })).toBe("Plan")
  expect(chatTitle({ title: "" })).toBe("New chat")
})

test("a status says who is working, who waits for the person and who waits for whom", () => {
  expect(statusLabel(status({ state: "running" }), agents)).toBe("Atlas is working")
  expect(statusLabel(status({ state: "running", agentIds: ["a", "b"] }), agents)).toBe("Atlas and Vera are working")
  expect(statusLabel(status({ state: "waiting" }), agents)).toBe("Atlas waits for your OK")
  expect(statusLabel(status({ state: "waiting", label: "question" }), agents)).toBe("Atlas asks you something")
  expect(statusLabel(status({ state: "failed" }), agents)).toBe("The last reply failed")
  expect(statusLabel(status({ waits: [{ agentId: "a", on: ["b"], taskChatId: null }] }), agents)).toBe("Atlas waits for Vera")
  expect(statusLabel(status({}), agents)).toBe("")
})
