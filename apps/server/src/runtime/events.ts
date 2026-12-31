// Live events per chat (each chat's hub) and the chats' statuses (who is at work, who waits on the person).
import type { Memory } from "@zorel/contracts"
import type { Approval, ChatEvent, ChatStatus } from "@zorel/contracts/events"
import { Effect, PubSub } from "effect"
import { notifyPerson, type PushReason } from "#server/devices/push"
import { listsChanged } from "#server/lib/changes"
import { WebPush } from "#server/devices/web-push"
import type { RuntimeBase } from "./core"
import { ev } from "./policy"
import type { FinishedTurn } from "./types"

export const makeEvents = ({ store }: RuntimeBase) =>
  Effect.gen(function* () {
    const hubs = new Map<string, PubSub.PubSub<ChatEvent>>()
    const hubOf = (chatId: string) => {
      let h = hubs.get(chatId)
      if (!h) {
        h = Effect.runSync(PubSub.unbounded<ChatEvent>())
        hubs.set(chatId, h)
      }
      return h
    }
    // Chats deleted in the last hour (spec 011): a late event from a turn still ending doesn't bring their hub back.
    // ponytail: in memory, enough since a restart starts with no hubs at all.
    const gone = new Map<string, number>()
    const publish = (chatId: string, e: ChatEvent) => (gone.has(chatId) ? Effect.void : PubSub.publish(hubOf(chatId), e).pipe(Effect.asVoid))
    // The person's phone and browsers hear it (push.ts). How to reach the browsers is taken here, once: an engine's callback
    // (a tool that asks) runs outside the server's context.
    const webPush = yield* WebPush
    const notify = (chatId: string, reason: PushReason) => notifyPerson(store, chatId, reason).pipe(Effect.provideService(WebPush, webPush))
    // A card that waits for the person: shown in its chat, and their phone hears "needs you" (push.ts).
    const announce = (approval: Approval) => Effect.andThen(publish(approval.chatId, ev("approval", { approval })), notify(approval.chatId, "needs-you"))
    // Memories kept or proposed from a chat: it shows them where they were learned (Keep / Discard, or Undo), from the list, which is read again.
    const remembered = (chatId: string, saved: ReadonlyArray<Memory>) =>
      Effect.andThen(publish(chatId, ev("remembered", { memories: saved.map((m) => ({ id: m.id, scope: m.scope, text: m.text })) })), listsChanged("memories"))
    const statusHub = yield* PubSub.unbounded<ChatStatus>()
    const finishedHub = yield* PubSub.unbounded<FinishedTurn>()
    const statuses = new Map<string, ChatStatus>()
    const idle = (chatId: string): ChatStatus => ({ chatId, state: "idle", agentId: null, label: "", unread: false, updatedAt: Date.now() })
    // Who in the chat waits on a teammate: the @mention hand-off still collecting answers here, and the tasks it gave
    // that will report back. Read on every status change, which every hand-off and report goes through.
    // ponytail: a task chat deleted mid-task leaves the wait shown until the chat's next status change.
    const waitsOf = (chatId: string) =>
      Effect.gen(function* () {
        const rounds = yield* store.openRounds(chatId)
        const tasks = (yield* store.openTasks({ chatId })).filter((t) => t.taskBy)
        const given = yield* Effect.forEach(tasks, (t) => Effect.map(store.chat(t.id), (c) => ({ agentId: t.taskBy!, on: c?.agentIds.slice(0, 1) ?? [], taskChatId: t.id })))
        return [...rounds.map((r) => ({ ...r, taskChatId: null })), ...given.filter((w) => w.on.length)]
      })
    // Several agents may work in a chat at once (spec 016): each running one keeps its own state and label here, and the
    // chat's status says the one waiting on the person first, else the first at work, with everyone at work in
    // `agentIds`. Idle or failed: the chat's whole state (its turns are over).
    const working = new Map<string, Map<string, { agentId: string | null; state: "running" | "waiting"; label: string }>>()
    const publishStatus = (chatId: string, state: ChatStatus["state"], agentId: string | null, label: string) =>
      Effect.gen(function* () {
        if (gone.has(chatId)) return
        const at = [...(working.get(chatId)?.values() ?? [])]
        const agentIds = at.flatMap((w) => (w.agentId ? [w.agentId] : []))
        const status: ChatStatus = { chatId, state, agentId, label, unread: false, updatedAt: Date.now(), waits: yield* waitsOf(chatId), ...(agentIds.length > 1 && { agentIds }) }
        statuses.set(chatId, status)
        yield* PubSub.publish(statusHub, status)
        yield* publish(chatId, ev("status", { status }))
      })
    const setStatus = (chatId: string, state: ChatStatus["state"], agentId: string | null, label: string) =>
      Effect.suspend(() => {
        if (state === "idle" || state === "failed") {
          working.delete(chatId)
          return publishStatus(chatId, state, agentId, label)
        }
        const at = working.get(chatId) ?? new Map()
        working.set(chatId, at.set(agentId ?? "-", { agentId, state, label }))
        const lead = [...at.values()].find((w) => w.state === "waiting") ?? [...at.values()][0]!
        return publishStatus(chatId, lead.state, lead.agentId, lead.label)
      })
    // An agent's turn ended while others go on: the chat's status is theirs.
    const clearStatus = (chatId: string, agentId: string | null) =>
      Effect.suspend(() => {
        const at = working.get(chatId)
        if (!at?.delete(agentId ?? "-") || !at.size) return Effect.void
        const lead = [...at.values()].find((w) => w.state === "waiting") ?? [...at.values()][0]!
        return publishStatus(chatId, lead.state, lead.agentId, lead.label)
      })
    // A card closed: its agent is back at work, but only while its turn still holds the chat (a card closed by the
    // turn's end, or its 30-minute timer firing later, must not bring back a "running" nobody will clear).
    const backToWork = (chatId: string, agentId: string | null, label: string) =>
      Effect.suspend(() => (working.get(chatId)?.has(agentId ?? "-") ? setStatus(chatId, "running", agentId, label) : Effect.void))
    return { hubs, hubOf, gone, publish, notify, announce, remembered, statusHub, finishedHub, statuses, idle, waitsOf, setStatus, clearStatus, backToWork }
  })
export type Events = Effect.Success<ReturnType<typeof makeEvents>>
