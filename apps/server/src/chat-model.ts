import type { Agent, Chat } from "@zorel/contracts"

// Which model, account and effort answer for an agent in a chat.
// Pinned (the person chose a model for the whole chat): every agent answers with the chat's setting.
// Automatic: each agent answers with its own. Callers without an agent pass the chat itself (its own setting).
export const answerSetting = (chat: Pick<Chat, "model" | "accountId" | "effort" | "modelPinned">, agent: Pick<Agent, "model" | "accountId" | "effort">) => (chat.modelPinned ? { model: chat.model, accountId: chat.accountId, effort: chat.effort } : { model: agent.model, accountId: agent.accountId, effort: agent.effort })

// What a PATCH does to modelPinned. An explicit modelPinned wins. Choosing a model or an account pins the chat to it;
// leaving both out changes nothing. Effort alone never pins: changing it must not swap the model of every agent.
// Picking "Automatic" sends modelPinned: false (main.ts then gives the chat its lead's model and account back).
export const pinnedAfter = (patch: { modelPinned?: boolean | undefined; model?: string | undefined; accountId?: string | null | undefined }): boolean | undefined =>
  patch.modelPinned ?? (patch.model !== undefined || patch.accountId !== undefined ? true : undefined)
