// Hand-offs between agents (chain.ts plans them): what a reply sets going, and tasks between agents (zorel_start_task)
// with their report back to the chat that asked.
import type { Agent, Chat } from "@zorel/contracts"
import type { ChainStop } from "@zorel/contracts/events"
import { Effect } from "effect"
import { activeMembers, teamsIn } from "../agent-teams"
import { closeRoundPlan, MAX_MENTIONS, planChain, SAME_STOP } from "../chain"
import { tasksChanged } from "../changes"
import { answerSetting } from "../chat-model"
import { members } from "../chat"
import { afterMention, mentioned, mentionedTeams } from "../context"
import type { TurnRow } from "../db"
import { notifyPerson } from "../push"
import { Actions } from "../audit"
import { MAX_REVIEW_ROUNDS, REVIEW_SHAPE, reportOutcome, reviewVerdict, TASK_SHAPE, taskTitle } from "../tasks"
import type { RuntimeCore } from "./core"
import { ev } from "./policy"

// The line the server puts before a review's report: the verdict it read (not the reviewer's word for it), and what comes next.
const verdictLine = (review: { round: number } | undefined, text: string) => {
  if (!review) return ""
  const v = reviewVerdict(text)
  const next =
    v === "approved" ? "" : review.round >= MAX_REVIEW_ROUNDS ? " No more rounds: tell the person what is still open (zorel_ask_user) instead of asking again." : " Fix what it found and ask again with zorel_request_review."
  return `Review verdict (read by the server): ${v ?? "none: the reviewer gave no readable verdict, so this is not approved"}. Round ${review.round} of ${MAX_REVIEW_ROUNDS}.${next}\n\n`
}

export const makeChaining = (rt: RuntimeCore) => {
  const { store, tasked, nameOf } = rt
  // A chained turn (queued and counted against the chain's budget in one write). from: the turn handing off (its
  // depth and outside flag carry over: outside text and what it hands off run at "ask", spec 011). routeTeamId: an
  // @team call, routed among the team's members when it starts. roundOf / taskId: the round it answers in and the
  // task its hand-off opened.
  const enqueueAgent = (chat: Chat, a: Agent, from: Pick<TurnRow, "depth" | "outside">, link: { routeTeamId?: string; roundOf?: string; taskId?: string } = {}) =>
    Effect.gen(function* () {
      const setting = answerSetting(chat, a) // pinned: the chat's model; automatic: this agent's
      const t = yield* store.enqueueChained({
        chatId: chat.id, agentId: a.id, model: setting.model, accountId: setting.accountId, depth: from.depth + 1, outside: from.outside, personId: rt.speaker.get(chat.id) ?? null,
        ...(link.routeTeamId && { route: true, routeTeamId: link.routeTeamId }), roundOf: link.roundOf ?? null, taskId: link.taskId ?? null
      })
      yield* rt.publish(chat.id, ev("queued", { turn: store.toTurn(t) }))
      return t
    })
  // The teams a text calls (spec 010), each as the first of its active members in the chat (none there: no call).
  // from: the agent handing off. A member's own team isn't called back (it would route to itself in a loop): it
  // names the teammate instead.
  const teamCalls = (chat: Chat, team: ReadonlyArray<Agent>, text: string, from?: string) =>
    Effect.gen(function* () {
      const called = mentionedTeams(text, teamsIn(yield* store.teams(), chat.projectId))
      return called.flatMap((t) => {
        const first = from && t.agentIds.includes(from) ? undefined : activeMembers(t, team)[0]
        return first ? [{ first, teamId: t.id }] : []
      })
    })
  // A hand-off by mention closes its task when the teammate answers "done" (or without a status), as the task outcome
  // rule does; partial and blocked record their outcome and keep it open; a pass drops it. A stopped or failed turn
  // leaves it open. True when it closed as done (progress).
  const settleTask = (taskId: string, done: { text: string; passed: boolean }) =>
    Effect.gen(function* () {
      const outcome = done.passed ? "dropped" : reportOutcome(done.text)
      if (outcome === "partial" || outcome === "blocked") yield* store.setTaskOutcome(taskId, outcome)
      else yield* store.setTaskClosed(taskId, outcome === "dropped" ? "dropped" : "done")
      yield* tasksChanged
      return outcome !== "dropped" && outcome !== "partial" && outcome !== "blocked"
    })
  const handoff = (row: TurnRow, from: Agent | undefined, to: ReadonlyArray<string>, via: "mention" | "reply" | "limit", stop?: ChainStop) =>
    rt.publish(row.chatId, ev("handoff", { turnId: row.id, from: from?.id ?? null, to: [...to], via, ...(stop && { stop }) }))
  // What a reply sets going (chain.ts decides; this reads the state and applies the plan). Runs after every turn,
  // failed ones too: a hand-off waiting on it must not wait forever.
  const chain = (row: TurnRow, done: { text: string; agent: Agent | undefined; team: Agent[]; passed: boolean } | undefined) =>
    Effect.gen(function* () {
      const chat = yield* store.chat(row.chatId)
      if (!chat) return
      const closedTask = row.taskId && done && (done.passed || done.text.trim()) ? yield* settleTask(row.taskId, done) : false
      const team = done?.team ?? (yield* members(store, chat))
      // The round this turn answers in (a teammate's answer to a hand-off by mention), while it still waits.
      const parent = row.roundOf ? yield* store.turnRow(row.roundOf) : undefined
      const round = parent && (parent.roundState === "open" || parent.roundState === "covered") ? parent : undefined
      // A teammate already given this work as a task (zorel_start_task) in this turn isn't called again by a mention
      // of it in the reply ("I've handed it to @tester"): one piece of work, one hand-off.
      const handed = tasked.get(row.id) ?? new Set<string>()
      tasked.delete(row.id)
      const from = done?.agent
      const text = done?.text ?? ""
      const named = done ? mentioned(text, team.filter((a) => a.id !== from?.id && !handed.has(a.id))) : []
      const calls = done ? (yield* teamCalls(chat, team, text, from?.id)).slice(0, Math.max(0, MAX_MENTIONS - named.length)) : []
      const state = yield* store.chainOf(chat.id)
      const asks = !!from && named.length > 0
      const [open, closed, lastReplies] = yield* Effect.all([
        asks ? store.tasks({ open: true, chatId: chat.id, limit: 200 }) : Effect.succeed([]),
        asks ? store.tasks({ open: false, chatId: chat.id, limit: 200 }) : Effect.succeed([]),
        from ? store.lastReplies(chat.id, from.id, SAME_STOP) : Effect.succeed([])
      ])
      const plan = planChain({
        from, text, named, calls: calls.length, round: round && { askerId: round.agentId }, afterMention: (a) => afterMention(text, a),
        open, done: closed.filter((t) => t.closed === "done" && (t.closedAt ?? 0) >= state.since), state, lastReplies, now: Date.now()
      })
      if (plan.covers) yield* store.coverRound(round!.id)
      // An answer that closes its task as done, or opens new work, is progress: for its round, or for the chain.
      if (closedTask || plan.newWork) yield* round ? store.roundProgress(round.id) : store.chainProgress(chat.id)
      if (plan.dropped.length) yield* handoff(row, from, plan.dropped.map((a) => a.id), "limit", "mentions")
      if (plan.repeats.length) yield* handoff(row, from, plan.repeats.map((a) => a.id), "limit", "repeat")
      if (plan.stop) {
        yield* Effect.logInfo("chaining stopped", { chatId: row.chatId, reason: plan.stop, depth: row.depth })
        // to: who the stop held back, so Continue can call them again (a message of yours resets the chain).
        yield* handoff(row, from, [...plan.run.map((p) => p.agent.id), ...calls.map((c) => c.first.id)], "limit", plan.stop)
      } else {
        for (const c of calls) yield* enqueueAgent(chat, c.first, row, { routeTeamId: c.teamId })
        if (plan.run.length) {
          yield* handoff(row, from, plan.run.map((p) => p.agent.id), "mention")
          // Rounds are per turn: two askers at once each get their own wrap-up.
          if (plan.opensRound) yield* store.openRound(row.id)
          for (const p of plan.run) {
            // Agent to agent, the hand-off is a task too (spec 027): it lists under Tarefas until the teammate answers.
            const made = p.title === undefined ? undefined : yield* store.createTask({ chatId: chat.id, taskChatId: null, agentId: p.agent.id, byAgentId: from!.id, title: p.title })
            yield* enqueueAgent(chat, p.agent, row, { ...(plan.opensRound && { roundOf: row.id }), ...(made && { taskId: made.id }) })
          }
          if (plan.run.some((p) => p.title !== undefined)) yield* tasksChanged
        }
      }
      if (round && (yield* store.roundPending(round.id, row.id)).length === 0) {
        const closedRound = yield* store.closeRound(round.id)
        if (!closedRound) return // another answer of the round closed it
        yield* store.chainRoundClosed(chat.id, closedRound.progress)
        const asker = team.find((a) => a.id === round.agentId)
        const next = closeRoundPlan(closedRound, (yield* store.chainOf(chat.id)).spent)
        if (asker && next.overBudget) yield* handoff(row, from, [asker.id], "limit", "budget")
        if (asker && next.wrapUp) {
          yield* handoff(row, from, [asker.id], "reply")
          yield* enqueueAgent(chat, asker, row)
        }
      }
    })

  // ---------- tasks between agents (zorel_start_task) ----------
  // outside (spec 011): asked from a turn that started with outside text; the task's turns run at "ask" too.
  const taskChat = (origin: Chat, by: Agent | undefined, target: Agent, label: string, reply: boolean) =>
    Effect.gen(function* () {
      const from = yield* store.chatAccess(origin.id)
      return yield* store.createChat({
        // The task runs at the target's own access (no chat level to inherit: see effectiveAccess).
        projectId: origin.projectId, agentIds: [target.id], model: target.model, accountId: target.accountId, effort: target.effort, access: null,
        title: `${target.name}: ${label.replace(/\s+/g, " ").slice(0, 60)}`, taskOf: reply ? origin.id : null, taskBy: by?.id ?? null, parentId: origin.id,
        ownerId: from?.ownerId ?? null, // a task is seen by whoever sees the chat it came from
        people: from?.visibility === "shared" ? from.people : undefined // spec 030: a shared channel's task, with its people
      })
    })
  const startTask = (origin: Chat, by: Agent | undefined, target: Agent, task: string, reply: boolean, outside = false, review?: { readonly round: number; readonly hash: string }) =>
    Effect.gen(function* () {
      const c = yield* taskChat(origin, by, target, review ? `Review: ${task}` : task, reply)
      // The task is kept in the list of tasks (spec 027), with its origin chat, its assignee and who handed it over.
      yield* store.createTask({ chatId: origin.id, taskChatId: c.id, agentId: target.id, byAgentId: by?.id ?? null, title: taskTitle(review ? `Review: ${task}` : task), ...(review && { kind: "review" as const, round: review.round, subjectHash: review.hash }) })
      yield* tasksChanged
      const back = review ? `You are reviewing ${nameOf(by)}'s work (round ${review.round} of ${MAX_REVIEW_ROUNDS}). Your final answer goes back to ${nameOf(by)}. ${REVIEW_SHAPE}` : reply ? `Your final answer goes back to ${nameOf(by)}. ${TASK_SHAPE}` : "Nobody waits on the answer; just do the work."
      yield* rt.addUserMessage(c.id, `Task from ${nameOf(by)}, in "${origin.title}":\n\n${task}\n\n${back}`, undefined, outside)
      yield* rt.enqueueFor(c, task, null, outside)
      return c.id
    })

  // A task's queue drained: its last answer goes back to the chat that asked, as a message from the teammate, and
  // the asking agent takes the next turn there (or the chat's lead, if it left). Once per task.
  const reportTask = (chatId: string, done: { text: string; agent: Agent | undefined } | undefined) =>
    Effect.gen(function* () {
      // The task's outcome (spec 027): "Status: done" closes it, partial and blocked keep it open.
      // Spec 053: a review's verdict is read here, by the server, from the reviewer's last "Verdict:" line. Without a
      // readable one it stays null and counts as not approved. approved and changes_requested finish the review (nobody
      // has to close it); blocked or no verdict keeps it open for the person.
      const reviewed = yield* store.setVerdict(chatId, done?.text ? reviewVerdict(done.text) : null)
      if (reviewed) {
        const v = done?.text ? reviewVerdict(done.text) : null
        if (v === "approved" || v === "changes_requested") yield* store.setTaskClosed(reviewed.id, "done")
        else yield* store.setTaskOutcome(reviewed.id, "blocked")
        yield* rt.audit.record(Actions.reviewVerdict, { target: { id: reviewed.agentId, name: reviewed.agentId }, after: { verdict: v ?? "none", round: reviewed.round, chatId: reviewed.chatId, by: reviewed.byAgentId }, actor: { type: "agent" as const, id: reviewed.agentId } })
        yield* tasksChanged
      }
      const outcome = reviewed ? null : reportOutcome(done?.text ?? "")
      if (outcome) {
        const asked = yield* store.reportTask(chatId, outcome)
        if (outcome === "done") yield* Effect.forEach(asked, (c) => notifyPerson(store, c, "your-turn"))
        yield* tasksChanged
      }
      const [task] = yield* store.openTasks({ id: chatId })
      if (!task?.taskOf) return
      yield* store.closeTask(chatId)
      const [origin, self] = [yield* store.chat(task.taskOf), yield* store.chat(chatId)]
      if (!origin || !self) return
      const link = `[Open the task](#/chat/${chatId})`
      const text = done?.text.trim() ? `${verdictLine(reviewed, done.text)}${done.text.trim()}\n\n${link}` : `The task "${self.title}" ended without an answer. ${link}`
      const outside = (yield* store.outsideIds(chatId)).size > 0 // a task started from outside text reports back as such (spec 011)
      const message = yield* store.addMessage({ chatId: origin.id, role: "assistant", agentId: done?.agent?.id ?? self.agentIds[0] ?? null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0, outside })
      yield* rt.publish(origin.id, ev("message", { message }))
      const team = yield* members(store, origin)
      const asker = team.find((a) => a.id === task.taskBy)
      const isLead = !asker || asker.id === team[0]?.id
      // The asker's own model (or the chat's for the lead), whatever the pin says.
      const who = asker ?? team[0]
      yield* rt.queueTurn(origin, { who, model: isLead ? origin.model : asker.model, accountId: isLead ? origin.accountId : asker.accountId, clientId: null, depth: 1, outside })
    })
  return { teamCalls, chain, taskChat, startTask, reportTask }
}
export type Chaining = ReturnType<typeof makeChaining>
