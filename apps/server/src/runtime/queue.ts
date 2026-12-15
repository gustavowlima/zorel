// Queueing turns: who answers a message, and the one way a turn is queued (published only after the write commits).
import type { Agent, Chat } from "@zorel/contracts"
import type { SelectionContext } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { MAX_MENTIONS } from "../chain.ts"
import { answerSetting } from "../chat-model.ts"
import { members } from "../chat.ts"
import { mentioned } from "../context.ts"
import type { TurnRow } from "../db.ts"
import { accountOwner } from "../visibility.ts"
import type { RuntimeCore } from "./core.ts"
import { ev } from "./policy.ts"
import type { TurnMark } from "./types.ts"

export const makeQueue = (rt: RuntimeCore) => {
  const { store } = rt
  // Who a turn speaks for (spec 014): whose message started it, else the chat's owner, else the one local owner. Their
  // personal memory is the one it hears and keeps (ownedStore), their browser logins the ones it uses.
  // ponytail: one speaker per chat at a time; two people sending to the same project chat at once may swap a handoff's
  // person. A person per message would need it threaded through every enqueue.
  const speaker = new Map<string, string>()
  const enqueue = (input: Parameters<typeof store.enqueueTurn>[0]) => store.enqueueTurn({ personId: speaker.get(input.chatId) ?? null, ...input })
  // The one way a turn is queued: each entry's model comes from answerSetting (pinned: the chat's; automatic: the
  // agent's) unless it names one. The writes (and the chain's reset, when asked) land in one transaction; "queued" is
  // said only after it commits, then the chat's worker is woken (kick: false leaves that to the caller).
  type QueueEntry = { readonly who: Agent | undefined } & Omit<Parameters<typeof store.enqueueTurn>[0], "chatId" | "agentId" | "model" | "accountId"> & { readonly model?: string; readonly accountId?: string | null }
  const queueTurns = (chat: Chat, entries: ReadonlyArray<QueueEntry>, opts: { readonly resetChain?: boolean; readonly kick?: boolean } = {}) =>
    Effect.gen(function* () {
      const queued = yield* store.atomically(
        Effect.gen(function* () {
          if (opts.resetChain) yield* store.chainReset(chat.id)
          return yield* Effect.forEach(entries, ({ who, ...input }) => {
            const setting = answerSetting(chat, who ?? chat)
            return enqueue({ chatId: chat.id, agentId: who?.id ?? null, model: setting.model, accountId: setting.accountId, ...input })
          })
        })
      )
      yield* Effect.forEach(queued, (t) => rt.publish(chat.id, ev("queued", { turn: store.toTurn(t) })), { discard: true })
      if (opts.kick !== false) yield* rt.ensureWorker(chat.id)
      return queued
    })
  const queueTurn = (chat: Chat, entry: QueueEntry) => Effect.map(queueTurns(chat, [entry]), (q) => q[0]!)
  const personOfTurn = (chatId: string, row: Pick<TurnRow, "personId">) => (row.personId ? Effect.succeed(row.personId) : accountOwner(store, chatId))

  const addUserMessage = (chatId: string, text: string, attachmentIds?: ReadonlyArray<string>, outside = false, authorPersonId: string | null = null) =>
    Effect.gen(function* () {
      const message = yield* store.addMessage({ chatId, role: "user", agentId: null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0, attachmentIds, outside, authorPersonId })
      yield* rt.publish(chatId, ev("message", { message }))
      return message.id
    })
  // A message that names no one, right after you spoke to a teammate by name and it answered: it goes on with that
  // teammate (a follow-up), not back to the lead. Your current message is the last one; the one before decides.
  const followUp = (chat: Chat, team: ReadonlyArray<Agent>) =>
    Effect.gen(function* () {
      if (team.length < 2) return undefined
      const recent = yield* store.recentMessages(chat.id, 20)
      const mine = recent.flatMap((m, i) => (m.role === "user" ? [i] : []))
      const before = mine.at(-2)
      if (before === undefined) return undefined
      const named = mentioned(recent[before]!.text, team)
      const answered = recent.slice(before + 1, mine.at(-1)).filter((m) => m.role === "assistant").at(-1)
      const who = named.find((a) => a.id === answered?.agentId)
      return who && who.id !== team[0]?.id ? who : undefined
    })
  // Who answers this text: the mentioned members, else the one a follow-up goes to, else the lead (the router picks
  // when a team has no one named: `route`).
  const recipientsOf = (chat: Chat, text: string) =>
    Effect.gen(function* () {
      const team = yield* members(store, chat)
      const lead = team[0]
      const targets: Array<Agent | undefined> = mentioned(text, team).slice(0, MAX_MENTIONS)
      const calls = (yield* rt.teamCalls(chat, team, text)).slice(0, MAX_MENTIONS - targets.length)
      const named = targets.length + calls.length > 0
      const follow = named ? undefined : yield* followUp(chat, team)
      const route = !named && !follow && team.length > 1
      if (!named) targets.push(follow ?? lead)
      return { lead, targets, route, calls }
    })
  // Queues a turn for each recipient, except `joined`: the agents whose running turns already took the message.
  const enqueueRecipients = (chat: Chat, plan: { lead: Agent | undefined; targets: ReadonlyArray<Agent | undefined>; route: boolean; calls: ReadonlyArray<{ first: Agent; teamId: string }> }, clientId: string | null, joined?: ReadonlyArray<string | null>, outside = false, artifactContext?: SelectionContext, mark?: TurnMark) =>
    Effect.gen(function* () {
      // your message: the chain's budget and stall count start again (outside text doesn't)
      const people = plan.targets.filter((a) => !joined?.includes(a?.id ?? null)).map((a) => ({ who: a, route: plan.route }))
      // Each @team: one turn the router gives to the member who fits (the first one on any failure).
      const calls = plan.calls.map((c) => ({ who: c.first as Agent | undefined, route: true, routeTeamId: c.teamId }))
      const queued = yield* queueTurns(chat, [...people, ...calls].map((e, i) => ({ ...e, clientId: i === 0 ? clientId : null, ...(i === 0 && artifactContext && { artifactContext }), ...(i === 0 && mark), depth: 0, outside })), { resetChain: !outside })
      return queued[0]?.id
    })
  // Queues who answers this text: the mentioned members, or the lead.
  const enqueueFor = (chat: Chat, text: string, clientId: string | null, outside = false, artifactContext?: SelectionContext, mark?: TurnMark) =>
    recipientsOf(chat, text).pipe(Effect.flatMap((plan) => enqueueRecipients(chat, plan, clientId, undefined, outside, artifactContext, mark)), Effect.map((id) => id!))
  return { speaker, queueTurns, queueTurn, personOfTurn, addUserMessage, recipientsOf, enqueueRecipients, enqueueFor }
}
export type Queue = ReturnType<typeof makeQueue>
