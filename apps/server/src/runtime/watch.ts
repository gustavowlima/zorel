// The watcher (spec 059): what happens to a reply that failed when a team still has a goal open, and the diary of it. No
// model decides anything here. A failure that passes by itself schedules the chat's own continuation (`chats.resume_at`,
// which the chat shows and can cancel); any other, or one that keeps coming back, waits for the person, who is told.
import type { Chat } from "@zorel/contracts"
import { Effect } from "effect"
import { listsChanged } from "#server/lib/changes"
import { members } from "#server/memory/chat"
import type { TurnRow } from "../db"
import { accountOwner } from "#server/access/visibility"
import type { RuntimeCore } from "./core"
import { quietly } from "./policy"

/** The waits before each new try. Mutable so tests need not wait. */
export const AGAIN = { waits: [60_000, 5 * 60_000, 15 * 60_000] }
/** How long the diary goes back when read. */
export const DIARY_MS = 7 * 24 * 60 * 60_000
export const DIARY_SOURCE = "zorel"
// "error": the engine failed without saying of what kind. Not here: sign-in, billing, the agent's own budgets, a loop, a
// restart midway through something that may have happened. Trying again doesn't fix those.
const PASSING: ReadonlySet<string> = new Set(["limit", "rate_limit", "unavailable", "network", "timeout", "error"])

/** When to try again after this failure, or null: it waits for the person. before: the agent's failures in a row until this one. */
export const nextTry = (why: { reason: string; until?: number | undefined }, before: number, now: number): number | null => {
  if (!PASSING.has(why.reason)) return null
  if (why.reason === "limit") return Math.max(why.until ?? now + 60 * 60_000, now + AGAIN.waits[0]!) // nothing is spent before the reset
  const wait = AGAIN.waits[before]
  return wait === undefined ? null : now + wait
}

export const makeWatch = (rt: RuntimeCore) => {
  const { store } = rt
  // Goals agents wrote on a team's board and nobody closed; a blocked one waits for the person.
  const openGoals = (chat: Chat) => (chat.agentIds.length < 2 ? Effect.succeed([]) : Effect.map(store.plannedTasks(chat.id), (all) => all.filter((t) => t.outcome !== "blocked")))

  // One line of the diary, in the log of events of whoever the chat works for. It carries no words of the conversation.
  const note: RuntimeCore["note"] = (chatId, kind, entry, key = crypto.randomUUID()) =>
    Effect.gen(function* () {
      const personId = yield* accountOwner(store, chatId)
      yield* store.recordSignal({ personId, source: DIARY_SOURCE, kind, key, at: Date.now(), payload: { chatId, ...entry } })
      yield* listsChanged("tasks", "chats") // the inbox reads its history again, and the chat when it goes on
      if (entry.needsYou) yield* rt.notify(chatId, "needs-you")
    })

  // A reply failed. until: when every account it could use is back from its limit.
  const failed: RuntimeCore["failed"] = (row, why) =>
    Effect.gen(function* () {
      const chat = yield* store.chat(row.chatId)
      if (!chat) return
      const goal = (yield* openGoals(chat)).length > 0
      const next = goal ? nextTry(why, yield* store.failuresInARow(row), Date.now()) : null
      if (next !== null) yield* store.setResumeAt(chat.id, next)
      // Without a goal, a chat at its limits still continues by itself (run-turn.ts).
      yield* note(chat.id, "work.failed", { agentId: row.agentId, reason: why.reason, next: next ?? (why.reason === "limit" ? chat.resumeAt : null), goal, needsYou: goal && next === null }, row.id)
    }).pipe(quietly("watcher", row.chatId)) // the reply is saved whatever happens here

  // The time set for a chat came. True: it was the watcher's, and it is seen to (the goal's agent goes on, or there is
  // nothing left to go on with). False: a chat that waited for its usage limit with no goal.
  const goOn: RuntimeCore["goOn"] = (chatId, at) =>
    Effect.gen(function* () {
      const chat = yield* store.chat(chatId)
      if (!chat) return true
      const person = yield* accountOwner(store, chatId)
      const mine = (yield* store.signalsOf(person, 0)).findLast((s) => s.source === DIARY_SOURCE && s.kind === "work.failed" && s.payload.chatId === chatId)
      if (!mine?.payload.goal || mine.payload.next !== at) return false
      const goal = (yield* openGoals(chat))[0]
      // Someone is at work, or a part still reports back: that calls the agent by itself.
      if (!goal || (yield* store.activeTurns(chatId)).length || (yield* store.openTasks({ chatId })).length || (yield* store.openWaits(chatId)).length) return true
      const row: TurnRow | undefined = yield* store.turnRow(mine.key)
      const team = yield* members(store, chat)
      const who = team.find((a) => a.id === row?.agentId) ?? team.find((a) => a.id === goal.byAgentId) ?? team[0]
      if (!who) return true
      yield* note(chatId, "work.again", { agentId: who.id, reason: String(mine.payload.reason), next: null, goal: true, needsYou: false })
      yield* rt.callGoal(chat, who, goal.id, row?.quiet ? null : (row?.promptId ?? null))
      return true
    })
  return { note, failed, goOn }
}
