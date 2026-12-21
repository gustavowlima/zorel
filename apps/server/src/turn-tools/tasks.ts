// zorel_start_task (a teammate's own chat for a piece of work) and zorel_task (the plan of this chat, spec 027).
import { Effect } from "effect"
import { tasksChanged } from "../changes"
import { MAX_REVIEW_ROUNDS, REVIEW_SUBJECT_MAX, sameWork, subjectHash, taskTitle } from "../tasks"
import { effectiveAccess, findAgent, MAX_OPEN_TASKS, MAX_TASK_DEPTH, narrower, REVIEW_TOOL, TASK_BOARD_TOOL, TASK_TOOL, visibleTo } from "../team"
import { crewIds } from "../route-helpers"
import { textResult } from "../tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

// zorel_start_task: checks, then the teammate's own chat. A teammate with wider access than the caller only
// works on the person's OK (delegating is not a way around one's own access).
const taskCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, step, finish }: TurnToolCtx, args: Record<string, unknown>) {
  const { store, askApproval, startTask, tasked, turnAccess, nameOf } = rt
  // Zorel's meetings agent hands work to any teammate (the chat holds only it), but always on the person's OK.
  const lender = agent?.builtin === "meetings"
  const everyone = yield* store.agents()
  const target = findAgent(visibleTo(everyone, lender ? everyone.map((a) => a.id) : [...chat.agentIds, ...(yield* crewIds(store, chat.projectId))]), args.agent)
  if (!target || target.builtin) return textResult(`No agent "${String(args.agent ?? "")}" here. Call zorel_list_agents.`, true)
  // The caller itself is a target too: its long work runs in its own chat while this conversation stays free.
  const self = target.id === agent?.id
  // Work goes only to members of this chat, or to the caller. An agent outside it is refused: the user adds it, or the agent does the work itself.
  if (!self && !lender && !chat.agentIds.includes(target.id)) return textResult(`${target.name} isn't in this chat. Suggest the user add them here, or do the work yourself.`, true)
  // A task chat is a task already: its agent does the work there and doesn't hand itself more.
  if (self && chat.parentId) return textResult("This chat is a task already: do the work here, or answer with what you have.", true)
  const task = typeof args.task === "string" ? args.task.trim() : ""
  if (!task || task.length > 8000) return textResult("task: what to do and the context it needs, up to 8000 characters.", true)
  // The same work already handed to the same teammate and still open (a retried call): no second task chat.
  const given = yield* store.tasks({ open: true, chatId: chat.id, limit: 200 })
  if (given.some((t) => t.agentId === target.id && t.byAgentId === (agent?.id ?? null) && sameWork(t.title, taskTitle(task)))) return textResult(`${target.name} already has this task open. Continue when its result arrives.`)
  const open = yield* store.openTasks()
  if (open.filter((t) => t.taskOf === chat.id).length >= MAX_OPEN_TASKS) return textResult(`This chat already waits on ${MAX_OPEN_TASKS} tasks. Continue when their results arrive.`, true)
  let depth = 0
  for (let up = open.find((t) => t.id === chat.id); up?.taskOf; up = open.find((t) => t.id === up!.taskOf)) depth++
  if (depth >= MAX_TASK_DEPTH) return textResult("This is already a task inside a task: do it here, or answer with what you have.", true)
  const s = yield* step(self ? "Task for yourself" : `Task for ${target.name}`, TASK_TOOL.name)
  const mine = turnAccess(agent, row) // the level this turn gives the caller
  // The level the teammate works at in its task chat (it inherits this chat's): more than the caller's asks first.
  // The caller's own task runs at its level this turn (an outside turn's task asks, as that turn would): no card.
  const theirs = effectiveAccess(target)
  if (!self && (lender || narrower(theirs, mine) !== theirs)) {
    const outcome = yield* askApproval(chat, row, agent, s, { kind: "tool", tool: TASK_TOOL.name, summary: lender ? `${nameOf(agent)} wants ${target.name} to work on a task from your meeting` : `${nameOf(agent)} wants ${target.name} (more access than ${nameOf(agent)}) to work on a task`, args: task, cwd: null, params: { target: target.id, task }, about: { what: "task", target: target.name } })
    if (outcome === "denied" || outcome === "expired") {
      yield* finish(s, "refused")
      return textResult("The user declined. Do what you can yourself, or ask them.", true)
    }
  }
  const reply = args.reply !== false
  const id = yield* startTask(chat, agent, target, task, reply, row.outside)
  tasked.set(row.id, new Set([...(tasked.get(row.id) ?? []), target.id]))
  yield* finish(s, "ok", `#/chat/${id}`)
  if (self) return textResult(reply ? "Started: you work on it in your own chat. Its answer comes back here as a message, and you continue then." : "Handed to yourself, in your own chat.")
  return textResult(reply ? `Started: ${target.name} works on it in its own chat. Its answer comes back here as a message, and you continue then.` : `Handed to ${target.name}, in its own chat.`)
})

// zorel_request_review (spec 053): a task whose report is a verdict. Checks in code: not itself, in this chat, a bounded
// number of rounds, never the same open review twice, and an approved subject is not reviewed again.
const reviewCall = Effect.fnUntraced(function* ({ rt, chat, row, agent, step, finish }: TurnToolCtx, args: Record<string, unknown>) {
  const { store, startTask, tasked, nameOf } = rt
  if (!agent) return textResult("Only an agent asks for a review.", true)
  const target = findAgent(visibleTo(yield* store.agents(), [...chat.agentIds, ...(yield* crewIds(store, chat.projectId))]), args.agent)
  if (!target || target.builtin) return textResult(`No agent "${String(args.agent ?? "")}" here. Call zorel_list_agents.`, true)
  if (target.id === agent.id) return textResult("You can't review your own work: ask another teammate.", true)
  if (!chat.agentIds.includes(target.id)) return textResult(`${target.name} isn't in this chat. Suggest the user add them here, or ask another teammate.`, true)
  const subject = typeof args.subject === "string" ? args.subject.trim() : ""
  if (!subject || subject.length > REVIEW_SUBJECT_MAX) return textResult(`subject: the work itself (the diff, the file, the text), up to ${REVIEW_SUBJECT_MAX} characters.`, true)
  const focus = typeof args.focus === "string" ? args.focus.trim().slice(0, 1000) : ""
  const hash = subjectHash(subject)
  // The rounds in a row since this agent's last approval from this reviewer (an approval starts a new piece of work).
  const asked = yield* store.reviewsAsked(chat.id, agent.id, target.id)
  if (asked.some((t) => !t.closed && !t.verdict && t.taskChatId)) return textResult(`${target.name} is still reviewing. Continue when the verdict arrives.`)
  const last = asked[0]
  if (last?.verdict === "approved" && last.subjectHash === hash) return textResult(`${target.name} already approved exactly this (round ${last.round}). No new review needed.`)
  const sinceApproval = []
  for (const t of asked) {
    if (t.verdict === "approved") break
    sinceApproval.push(t)
  }
  const round = sinceApproval.length + 1
  if (round > MAX_REVIEW_ROUNDS) return textResult(`${target.name} has reviewed this ${MAX_REVIEW_ROUNDS} times without approving. Don't ask again: tell the person what is still open (zorel_ask_user).`, true)
  const open = yield* store.openTasks()
  if (open.filter((t) => t.taskOf === chat.id).length >= MAX_OPEN_TASKS) return textResult(`This chat already waits on ${MAX_OPEN_TASKS} tasks. Continue when their results arrive.`, true)
  let depth = 0
  for (let up = open.find((t) => t.id === chat.id); up?.taskOf; up = open.find((t) => t.id === up!.taskOf)) depth++
  if (depth >= MAX_TASK_DEPTH) return textResult("This is already a task inside a task: answer with what you have.", true)
  const s = yield* step(`Review by ${target.name}`, REVIEW_TOOL.name)
  const id = yield* startTask(chat, agent, target, `${focus ? `Check: ${focus}\n\n` : ""}${subject}`, true, row.outside, { round, hash })
  tasked.set(row.id, new Set([...(tasked.get(row.id) ?? []), target.id]))
  yield* finish(s, "ok", `#/chat/${id}`)
  return textResult(`Review asked of ${target.name} (round ${round} of ${MAX_REVIEW_ROUNDS}). The verdict comes back here as a message, and you continue then. Until it says approved, don't call this work approved.`)
})

// zorel_task (spec 027): the plan of this chat. Create for anyone in it; retitle or close only the tasks of this chat.
const boardTaskCall = Effect.fnUntraced(function* ({ rt, chat, agent }: TurnToolCtx, args: Record<string, unknown>) {
  const { store, nameOf } = rt
  const all = visibleTo(yield* store.agents(), [...chat.agentIds, ...(yield* crewIds(store, chat.projectId))])
  const title = typeof args.title === "string" ? taskTitle(args.title) : ""
  if (args.action === "create") {
    if (!title) return textResult("Give the task a title.", true)
    const who = args.agent === undefined ? agent : findAgent(all, args.agent)
    if (!who) return textResult(args.agent === undefined ? "Name the agent (id or @handle)." : `No agent "${String(args.agent)}" here. Find one with zorel_list_agents.`, true)
    if (who.id !== agent?.id && !chat.agentIds.includes(who.id)) return textResult(`${who.name} isn't in this chat. Suggest the user add them here, or keep the task for yourself.`, true)
    const made = yield* store.createTask({ chatId: chat.id, taskChatId: null, agentId: who.id, byAgentId: agent && who.id !== agent.id ? agent.id : null, title })
    yield* tasksChanged
    return textResult(JSON.stringify({ id: made.id, title: made.title, agent: nameOf(who) }))
  }
  const task = typeof args.task === "string" ? (yield* store.task(args.task)) : undefined
  if (!task || task.chatId !== chat.id) return textResult("No task with that id in this chat. Make one with action create.", true)
  if (args.action === "update") {
    if (!title) return textResult("Give the new title.", true)
    yield* store.setTaskTitle(task.id, title)
    yield* tasksChanged
    return textResult(JSON.stringify({ id: task.id, title }))
  }
  if (args.action === "close") {
    // A hand-off's task closes by its report (its agent's "Status:" line), not while its agent still works on it.
    if (task.taskChatId) return textResult("This task is a hand-off: its report closes it. Retitle it or leave it open.", true)
    yield* store.setTaskClosed(task.id, "done")
    yield* tasksChanged
    return textResult(JSON.stringify({ id: task.id, closed: "done" }))
  }
  return textResult("Use action create, update or close.", true)
})

export const tasks: TurnToolModule = {
  defs: [TASK_TOOL, REVIEW_TOOL, TASK_BOARD_TOOL],
  handle: (ctx, name, args) => (name === TASK_TOOL.name ? taskCall(ctx, args) : name === REVIEW_TOOL.name ? reviewCall(ctx, args) : boardTaskCall(ctx, args))
}
