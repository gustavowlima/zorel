// Hand-offs between agents (chain.ts plans them): what a reply sets going, and tasks between agents (zorel_start_task)
// with their report back to the chat that asked.
import type { Agent, Chat } from "@zorel/contracts"
import type { ChainStop } from "@zorel/contracts/events"
import { Effect } from "effect"
import { activeMembers, teamsIn } from "#server/agents/agent-teams"
import { closeRoundPlan, followUpPlan, MAX_CHAIN_TURNS, MAX_MENTIONS, planChain, SAME_STOP } from "./chain-plan"
import { listsChanged, tasksChanged } from "#server/lib/changes"
import { answerSetting } from "./chat-model"
import { members } from "#server/memory/chat"
import { afterMention, mentioned, mentionedTeams } from "#server/memory/context"
import type { TurnRow } from "../db"
import { Actions } from "#server/access/audit"
import { addChecks, asksAsker, checksText, MAX_REVIEW_ROUNDS, MAX_TASK_QUESTIONS, REVIEW_SHAPE, reportOutcome, reviewVerdict, TASK_SHAPE, taskTitle, unproven } from "./tasks"
import { HELD } from "./approvals"
import type { RuntimeCore } from "./core"
import { ev, NOTHING_TO_REPORT } from "./policy"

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
  const enqueueAgent = (chat: Chat, a: Agent, from: Pick<TurnRow, "depth" | "outside" | "requestId" | "personId">, link: { routeTeamId?: string; roundOf?: string; taskId?: string } = {}) =>
    Effect.gen(function* () {
      const setting = answerSetting(chat, a) // pinned: the chat's model; automatic: this agent's
      const t = yield* store.enqueueChained({
        chatId: chat.id, agentId: a.id, model: setting.model, accountId: setting.accountId, depth: from.depth + 1, outside: from.outside, personId: from.personId,
        ...(link.routeTeamId && { route: true, routeTeamId: link.routeTeamId }), roundOf: link.roundOf ?? null, taskId: link.taskId ?? null, requestId: from.requestId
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
      const answered = yield* answerQuestion(row.id, done && !done.passed && done.text.trim() ? { text: done.text.trim(), agent: done.agent } : undefined)
      const chat = yield* store.chat(row.chatId)
      if (!chat) return
      const closedTask = row.taskId && done && (done.passed || done.text.trim()) ? yield* settleTask(row.taskId, done) : false
      const team = done?.team ?? (yield* members(store, chat))
      // The round this turn answers in (a teammate's answer to a hand-off by mention), while it still waits.
      const parent = row.roundOf ? yield* store.turnRow(row.roundOf) : undefined
      const round = parent && (parent.roundState === "open" || parent.roundState === "covered") ? parent : undefined
      // A teammate already given this work as a task (zorel_start_task) in this turn isn't called again by a mention
      // of it in the reply ("I've handed it to @tester"): one piece of work, one hand-off. Nor is the teammate whose
      // question this turn answered: the answer went to its task.
      const handed = new Set([...(tasked.get(row.id) ?? []), ...(answered ? [answered] : [])])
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
            const made = p.title === undefined ? undefined : yield* store.createTask({ chatId: chat.id, taskChatId: null, agentId: p.agent.id, byAgentId: from!.id, title: p.title, requestId: row.requestId })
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
        projectId: origin.projectId, agentIds: [target.id], access: null,
        // A chat with one model for everyone gives it to its tasks too (spec 058); else the target's own.
        ...(origin.modelPinned ? { model: origin.model, modelPinned: true, accountId: origin.accountId, effort: origin.effort } : { model: target.model, accountId: target.accountId, effort: target.effort }),
        title: `${target.name}: ${label.replace(/\s+/g, " ").slice(0, 60)}`, taskOf: reply ? origin.id : null, taskBy: by?.id ?? null, parentId: origin.id,
        ownerId: from?.ownerId ?? null, // a task is seen by whoever sees the chat it came from
        people: from?.visibility === "shared" ? from.people : undefined // spec 030: a shared channel's task, with its people
      })
    })
  // context: what surrounds the task (spec 055), already quoted and bounded. continues: the earlier task that goes on in
  // its own chat instead of a new one.
  // turnId: the caller's turn, whose tasks report back together. planned: the board's own entry for this work, which
  // becomes the hand-off instead of a second one (spec 058). checks: what counts as done, added to what it already had.
  const startTask: RuntimeCore["startTask"] = (origin, by, target, task, { reply, outside = false, review, context, continues, turnId, requestId, planned, checks = [] }) =>
    Effect.gen(function* () {
      const c = continues?.chat ?? (yield* taskChat(origin, by, target, review ? `Review: ${task}` : task, reply))
      // The task is kept in the list of tasks (spec 027), with its origin chat, its assignee and who handed it over.
      const id = continues?.id ?? planned ?? (yield* store.createTask({ chatId: origin.id, taskChatId: c.id, agentId: target.id, byAgentId: by?.id ?? null, title: taskTitle(review ? `Review: ${task}` : task), requestId, ...(review && { kind: "review" as const, round: review.round, subjectHash: review.hash, tree: review.tree }) })).id
      if (continues) yield* store.reopenTask(id, c.id, reply ? origin.id : null)
      else if (planned) yield* store.setTaskChat(planned, c.id)
      const list = yield* store.editChecks(id, (had) => addChecks(had, checks))
      yield* store.setTaskTurn(c.id, turnId)
      yield* store.chainProgress(origin.id)
      yield* tasksChanged
      const back = review ? `You are reviewing ${nameOf(by)}'s work (round ${review.round} of ${MAX_REVIEW_ROUNDS}). Your final answer goes back to ${nameOf(by)}. ${REVIEW_SHAPE}` : reply ? `Your final answer goes back to ${nameOf(by)}. ${TASK_SHAPE}` : "Nobody waits on the answer; just do the work."
      const heading = `Task from ${nameOf(by)}, in "${origin.title}"${continues ? ", going on from the work above" : ""}:`
      yield* rt.addUserMessage(c.id, [heading, task, checksText(id, list), context, back].filter(Boolean).join("\n\n"), undefined, outside)
      yield* rt.enqueueFor(c, task, null, outside)
      return { id, chatId: c.id }
    })

  // Who hears from a task in the chat that asked: the asking agent, or the chat's lead if it left. The model is the chat's
  // for the lead and in a chat with one model for everyone, else the agent's own.
  const listener = (origin: Chat, team: ReadonlyArray<Agent>, by: string | null) => {
    const asker = team.find((a) => a.id === by)
    const chats = origin.modelPinned || !asker || asker.id === team[0]?.id
    return { who: asker ?? team[0], model: chats ? origin.model : asker.model, accountId: chats ? origin.accountId : asker.accountId }
  }

  // ---------- a task's question goes to its asker first (spec 055) ----------
  // Sends it to the chat that asked, as a message from the teammate, and gives the asker the next turn there: its reply is
  // the answer. Nobody holds a turn meanwhile. Answers the asker, or nothing when the person should be asked instead: no
  // agent waits for this task, it left, the person started this turn, or the question had its one trip.
  const askAsker = (chat: Chat, row: TurnRow, agent: Agent | undefined, question: string, options: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      const [open] = yield* store.openTasks({ id: chat.id })
      if (!open?.taskOf || !open.taskBy || !asksAsker(open.question, question)) return undefined
      const last = (yield* store.messagesWindow(chat.id, 0, row.createdAt, 50)).filter((m) => m.role === "user").at(-1)
      if (last?.authorPersonId) return undefined // the person wrote here: they are the one to ask
      if ((yield* store.pendingQuestions(row.id)).length) return undefined // this turn answers another task's question: it doesn't travel further up
      const task = yield* store.taskOfChat(chat.id)
      if (task?.kind !== "work" || task.agentId !== agent?.id) return undefined
      const origin = yield* store.chat(open.taskOf)
      const team = origin ? yield* members(store, origin) : []
      const asker = team.find((a) => a.id === open.taskBy)
      // Zorel's meetings agent lends work outside its chat, each time on the person's card: its words don't go out without one.
      if (!origin || !asker || asker.builtin) return undefined
      const outside = row.outside || (yield* store.outsideIds(chat.id)).size > 0
      const text = [`Question about "${task.title}":`, question, options.map((o) => `- ${o}`).join("\n"), `[Open the task](#/chat/${chat.id})`].filter(Boolean).join("\n\n")
      const { model, accountId } = listener(origin, team, asker.id)
      // The message, the asker's turn and the link between them land together: a restart never finds half of it.
      const sent = yield* store.atomically(
        Effect.gen(function* () {
          const message = yield* store.addMessage({ chatId: origin.id, role: "assistant", agentId: agent.id, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0, outside })
          const turn = yield* store.enqueueTurn({ chatId: origin.id, agentId: asker.id, model, accountId, personId: rt.speaker.get(origin.id) ?? null, clientId: null, promptId: message.id, depth: 1, outside, requestId: task.requestId })
          yield* store.setTaskQuestion(chat.id, { text: question, turnId: turn.id, asked: (open.question?.asked ?? 0) + 1 })
          return { message, turn }
        })
      )
      yield* rt.publish(origin.id, ev("message", { message: sent.message }))
      yield* rt.publish(origin.id, ev("queued", { turn: store.toTurn(sent.turn) }))
      yield* rt.ensureWorker(origin.id)
      return asker
    })
  // The asker's turn is over (or never ran: no answer). The task's agent goes on in its own chat with the answer, or is
  // told to ask the person. Once per question. Answers the task's agent, when the turn did answer it.
  const answerQuestion = (turnId: string, answer: { text: string; agent: Agent | undefined } | undefined) =>
    Effect.gen(function* () {
      const [q] = yield* store.pendingQuestions(turnId)
      if (!q) return undefined
      yield* store.setTaskQuestion(q.chatId, { ...q.question, turnId: null, ...(!answer && { asked: MAX_TASK_QUESTIONS }) })
      const self = yield* store.chat(q.chatId)
      if (!self) return undefined
      const task = yield* store.taskOfChat(self.id)
      const team = yield* members(store, self)
      const who = team.find((a) => a.id === task?.agentId) ?? team[0]
      // Its agent left meanwhile: nobody goes on, and the asker hears so.
      if (!who) return yield* Effect.as(reportTask(self.id, undefined), undefined)
      const outside = q.outside === true || (yield* store.outsideIds(self.id)).size > 0
      const text = answer
        ? `Answer from ${nameOf(answer.agent)} to "${q.question.text}":\n\n${answer.text}\n\nGo on with the task. If this doesn't settle it, ask the same question again with zorel_ask_user: it goes to the person then.`
        : `"${q.question.text}" got no answer from the agent that gave you this task. If you still need it, ask again with zorel_ask_user: it goes to the person now. Else go on with your best judgment and say what you assumed.`
      const promptId = yield* rt.addUserMessage(self.id, text, undefined, outside)
      yield* rt.queueTurn(self, { who, clientId: null, promptId, depth: 0, outside })
      return answer ? who.id : undefined
    })
  // Questions whose asker's turn can't answer any more: gone with its chat, or (at boot) over without the hand-back.
  const dropLostQuestions = (atBoot: boolean) =>
    Effect.gen(function* () {
      for (const q of yield* store.pendingQuestions()) if (q.state === null || (atBoot && q.state !== "queued" && q.state !== "running")) yield* answerQuestion(q.question.turnId!, undefined)
    })

  // A task's queue drained: its last answer goes back to the chat that asked, as a message from the teammate, and
  // the asking agent takes the next turn there (or the chat's lead, if it left). Once per task.
  const reportTask: RuntimeCore["reportTask"] = (chatId, done) =>
    Effect.gen(function* () {
      // Its agent left a command running (spec 063) and goes on when that ends: this isn't its result yet. The second look
      // is for one that ended while this chat's worker was closing: its turn is in the queue.
      if ((yield* store.openWaits(chatId)).length || (yield* store.queuedTurns(chatId)).length) return
      const [task] = yield* store.openTasks({ id: chatId })
      // Its agent ended its turn to wait for the asker's answer (spec 055): not a report. One that failed or was stopped
      // waits no more, and reports as any other.
      if (task?.question?.turnId) {
        if (done) return
        yield* store.setTaskQuestion(chatId, { ...task.question, turnId: null })
      }
      // The task's outcome (spec 027): "Status: done" closes it, partial and blocked keep it open.
      // Spec 058: done is done once every item of its list has its proof; without one it's partial, and the asker hears which.
      const its = yield* store.taskOfChat(chatId)
      const review = its?.kind === "review" && !its.closed
      const own = review ? undefined : its
      const missing = own && !own.closed ? unproven(own.checks) : ""
      const said = review ? null : reportOutcome(done?.text ?? "")
      // An answer without its Status line is often a word on the way, not the result: its agent is asked once to hand it in.
      if (task && own && !own.closed && !said && done?.agent && done.text.trim() && !done.followUp) {
        const chat = yield* store.chat(chatId)
        if (chat && (yield* store.chainOf(chatId)).spent < MAX_CHAIN_TURNS) return void (yield* callBack(chat, done.agent, { model: chat.model, accountId: chat.accountId, outside: (yield* store.outsideIds(chatId)).size > 0, followUp: true }, own.id))
      }
      const outcome = said === "done" && missing ? "partial" : said
      const verdict = review && done?.text ? reviewVerdict(done.text) : null
      const blocked = outcome === "blocked" || verdict === "blocked"
      // Spec 060: what it did in a copy joins the project before anyone hears of it. A part that failed or is blocked stays there.
      const copied = Object.values((yield* store.chat(chatId))?.agentWorktrees ?? {}).some((w) => w.base !== undefined)
      const answered = !!done?.text.trim() && !blocked
      const part = copied && answered ? yield* rt.joinPart(chatId) : undefined
      if (part?.state === "back") return
      // Spec 053: a review's verdict is read here, by the server, from the reviewer's last "Verdict:" line. Without a
      // readable one it stays null and counts as not approved. approved and changes_requested finish the review (nobody
      // has to close it); blocked or no verdict keeps it open for the person. After the join: sent back to settle a clash,
      // its reviewer isn't done, and the verdict is the one it ends with.
      const reviewed = review ? yield* store.setVerdict(chatId, verdict) : undefined
      if (reviewed) {
        if (verdict === "approved" || verdict === "changes_requested") yield* store.setTaskClosed(reviewed.id, "done")
        else yield* store.setTaskOutcome(reviewed.id, "blocked")
        yield* rt.audit.record(Actions.reviewVerdict, { target: { id: reviewed.agentId, name: reviewed.agentId }, after: { verdict: verdict ?? "none", round: reviewed.round, chatId: reviewed.chatId, by: reviewed.byAgentId }, actor: { type: "agent" as const, id: reviewed.agentId } })
        yield* tasksChanged
      }
      const copyLine = part?.said || (copied && !answered ? "Its changes are not in the project: they are in its copy, where it goes on if you give it this task again (continues), or the person merges or discards them in its chat." : "")
      if (outcome) {
        const asked = yield* store.reportTask(chatId, outcome)
        if (outcome === "done") yield* Effect.forEach(asked, (c) => rt.notify(c, "your-turn"))
        yield* tasksChanged
      }
      if (!task?.taskOf) return
      const [origin, self] = [yield* store.chat(task.taskOf), yield* store.chat(chatId)]
      if (!origin || !self) return void (yield* store.closeTask(chatId))
      const link = `[Open the task](#/chat/${chatId})`
      const text = done?.text.trim() ? `${verdictLine(reviewed, done.text)}${missing && `Without proof yet (read by the server): ${missing}. Check it yourself and mark it (zorel_task check, task ${own!.id}), or send it back with continues.\n\n`}${[done.text.trim(), copyLine, link].filter(Boolean).join("\n\n")}` : [`The task "${self.title}" ended without an answer. ${link}`, copyLine].filter(Boolean).join("\n\n")
      const outside = (yield* store.outsideIds(chatId)).size > 0 // a task started from outside text reports back as such (spec 011)
      const { message, left } = yield* store.atomically(
        Effect.gen(function* () {
          const message = yield* store.addMessage({ chatId: origin.id, role: "assistant", agentId: done?.agent?.id ?? self.agentIds[0] ?? null, text, model: null, error: null, steps: [], inputTokens: 0, outputTokens: 0, outside })
          return { message, left: yield* store.closeTask(chatId, message.id) }
        })
      )
      yield* rt.publish(origin.id, ev("message", { message }))
      // Tasks given in one turn wake their asker once, when the last one is in (spec 058): each result is on screen
      // already. One that failed or is blocked wakes it at once: there is something to decide.
      const stuck = !done?.text.trim() || blocked
      if (!stuck && (yield* stillAtWork(left)) > 0) return
      const { who, model, accountId } = listener(origin, yield* members(store, origin), task.taskBy)
      if (who) yield* callBack(origin, who, { model, accountId, promptId: message.id, outside, requestId: its?.requestId }, task.turn ?? message.id)
    })

  // Of these task chats, how many work on. One whose card has waited too long doesn't count: its asker goes on without it.
  const stillAtWork = (ids: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      if (!ids.length) return 0
      const held = new Set((yield* store.openApprovals()).filter((a) => a.createdAt <= Date.now() - HELD.ms).map((a) => a.chatId))
      return ids.filter((id) => !held.has(id)).length
    })

  // A card in a task has had no answer for a while (spec 058): the agent waiting for that task gets a turn, for what doesn't
  // depend on it. The card stays as it is, the person's to decide.
  const heldUp: RuntimeCore["heldUp"] = (taskChatId) =>
    Effect.gen(function* () {
      const [task] = yield* store.openTasks({ id: taskChatId })
      const origin = task?.taskOf && task.taskBy ? yield* store.chat(task.taskOf) : undefined
      if (!task || !origin) return
      const { who, model, accountId } = listener(origin, yield* members(store, origin), task.taskBy)
      if (!who || who.builtin) return
      const promptId = task.turn ? (yield* store.unreadReports({ turnId: task.turn }, who.id)).at(-1) : undefined // the other parts' results, not lost to a reply under way
      yield* callBack(origin, who, { model, accountId, ...(promptId && { promptId }), outside: (yield* store.outsideIds(origin.id)).size > 0, followUp: true, requestId: (yield* store.taskOfChat(taskChatId))?.requestId }, task.turn ?? taskChatId)
    })

  // The agents stop here until the person writes: the chat says so, and so does the diary (spec 059).
  const stopped = (chatId: string, turnId: string, who: Agent, stop: "budget" | "stall") =>
    Effect.andThen(
      rt.publish(chatId, ev("handoff", { turnId, from: null, to: [who.id], via: "limit", stop })),
      rt.note(chatId, "work.stopped", { agentId: who.id, reason: stop, next: null, goal: true, needsYou: true })
    )

  // An agent goes on by itself (a result came back, a goal is still open): within the chain's budget, as any turn no person
  // asked for (spec 058). Past it the chat says so, with Continue.
  const callBack = (chat: Chat, who: Agent, input: { model: string; accountId: string | null; promptId?: string; outside: boolean; followUp?: boolean; requestId?: string | null | undefined; waitId?: string; personId?: string | null }, turnId: string) =>
    Effect.gen(function* () {
      if ((yield* store.chainOf(chat.id)).spent >= MAX_CHAIN_TURNS) return yield* Effect.as(stopped(chat.id, turnId, who, "budget"), false)
      if (chat.resumeAt !== null) yield* Effect.andThen(store.setResumeAt(chat.id, null), listsChanged("chats")) // it goes on now: a try set for later isn't needed
      const from = yield* store.turnRow(turnId) // it goes on for whoever that turn spoke for, not whoever wrote here last
      const turn = yield* store.enqueueChained({ chatId: chat.id, agentId: who.id, depth: 1, personId: from ? from.personId : (rt.speaker.get(chat.id) ?? null), ...input })
      yield* rt.publish(chat.id, ev("queued", { turn: store.toTurn(turn) }))
      yield* rt.ensureWorker(chat.id)
      return true
    })
  const callFor: RuntimeCore["callFor"] = (chat, agentId, input, turnId) =>
    Effect.gen(function* () {
      const { who, model, accountId } = listener(chat, yield* members(store, chat), agentId)
      return who ? yield* callBack(chat, who, { model, accountId, ...input }, turnId) : false
    })

  // A team's chat went quiet (spec 058): nobody works in it or on a task it waits for. A goal still open on its board calls
  // the agent that wrote it, so work doesn't stop halfway. last: the reply it ended with.
  const followUp: RuntimeCore["followUp"] = (chatId, last) =>
    Effect.gen(function* () {
      if (last.trim() === NOTHING_TO_REPORT) return
      const chat = yield* store.chat(chatId)
      if (!chat || chat.agentIds.length < 2 || (yield* store.openTasks({ chatId })).length || (yield* store.openWaits(chatId)).length) return
      const goals = (yield* store.plannedTasks(chatId)).filter((t) => t.outcome !== "blocked") // blocked: it waits for the person
      const goal = goals[0]
      if (!goal) return
      const plan = followUpPlan(yield* store.chainOf(chatId))
      const { who, model, accountId } = listener(chat, yield* members(store, chat), goal.byAgentId)
      if (!who) return
      if (plan === "stall") return yield* stopped(chatId, goal.id, who, "stall")
      yield* store.chainRoundClosed(chatId, false) // counts toward the stall until something moves
      yield* callBack(chat, who, { model, accountId, outside: (yield* store.outsideIds(chatId)).size > 0, followUp: true, requestId: goal.requestId }, goal.id)
    })
  // The watcher calls the agent of an open goal again (spec 059). promptId: what the failed reply was answering.
  const callGoal: RuntimeCore["callGoal"] = (chat, who, goalId, promptId) =>
    Effect.gen(function* () {
      const { model, accountId } = listener(chat, yield* members(store, chat), who.id)
      yield* callBack(chat, who, { model, accountId, ...(promptId && { promptId }), outside: (yield* store.outsideIds(chat.id)).size > 0, followUp: true, requestId: (yield* store.task(goalId))?.requestId }, goalId)
    })
  return { teamCalls, chain, taskChat, startTask, reportTask, followUp, callBack, callFor, callGoal, heldUp, askAsker, answerQuestion, dropLostQuestions }
}
export type Chaining = ReturnType<typeof makeChaining>
