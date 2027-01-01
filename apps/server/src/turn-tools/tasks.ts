// zorel_start_task (a teammate's own chat for a piece of work) and zorel_task (the plan of this chat, spec 027).
import type { Agent, Task } from "@zorel/contracts"
import { Effect } from "effect"
import { tasksChanged } from "#server/lib/changes"
import { addChecks, boardText, doneWhen, MAX_REVIEW_ROUNDS, PROOF_MAX, REVIEW_SUBJECT_MAX, sameWork, subjectHash, taskContext, taskTitle, unproven } from "#server/runtime/tasks"
import { members, projectFor } from "#server/memory/chat"
import { effectiveAccess, findAgent, MAX_TASK_DEPTH, narrower, REVIEW_TOOL, TASK_BOARD_TOOL, TASK_TOOL, visibleTo } from "#server/agents/team"
import { MAX_OPEN_TASKS_KEY, parseMaxOpenTasks } from "../runtime/preferences"
import { crewIds } from "#server/http/route-helpers"
import { textResult } from "#server/connectors/tools"
import type { TurnToolCtx, TurnToolModule } from "./context"

// What a task's agent is told about the request around it (spec 055): the message that started this turn and the other
// hand-offs since it. Everyone in the chat can read both, and a task's agent is in the chat (the meetings lender's isn't:
// it gets none). Text from outside is quoted only in a turn that carries its mark.
const contextFor = Effect.fnUntraced(function* ({ rt, chat, row }: TurnToolCtx, besides?: string) {
  const { store, nameOf } = rt
  const outside = yield* store.outsideIds(chat.id)
  const asked = (yield* store.messagesWindow(chat.id, 0, row.createdAt, 100)).filter((m) => m.role === "user" && (row.outside || !outside.has(m.id))).at(-1)
  if (!asked) return ""
  const all = [...(yield* store.tasks({ open: true, chatId: chat.id, limit: 50 })), ...(yield* store.tasks({ open: false, chatId: chat.id, limit: 50 }))]
  const team = yield* members(store, chat)
  return taskContext(asked.text, all.filter((t) => t.id !== besides && t.createdAt > asked.at).sort((a, b) => a.createdAt - b.createdAt).map((t) => ({ ...t, who: nameOf(team.find((a) => a.id === t.agentId)) })))
})

// Why this chat can't wait on one more task; undefined when it can. besides: a task going on, not counted twice.
const tooMany = Effect.fnUntraced(function* ({ rt: { store }, chat }: TurnToolCtx, besides?: string) {
  const most = parseMaxOpenTasks(yield* store.preference(MAX_OPEN_TASKS_KEY))
  const waiting = (yield* store.openTasks()).filter((t) => t.taskOf === chat.id && t.id !== besides).length
  return waiting >= most ? `This chat already waits on ${most} tasks. Continue when their results arrive.` : undefined
})

// The earlier task a call goes on with, or why it can't: only the caller's own, in this chat, with this teammate.
const earlierTask = Effect.fnUntraced(function* ({ rt, chat, agent }: TurnToolCtx, target: Agent, ref: string) {
  const { store, nameOf } = rt
  const found = (yield* store.task(ref)) ?? (yield* store.taskOfChat(ref)) // the report's link carries its chat's id
  if (!found || found.chatId !== chat.id || found.byAgentId !== agent?.id) return "continues: no task you gave in this chat has that id. Leave it out to start a new one."
  if (found.kind === "review") return "continues: that was a review. Ask for another round with zorel_request_review."
  if (found.agentId !== target.id) return `continues: that task belongs to ${nameOf(yield* store.agent(found.agentId))}, not ${target.name}. Name that agent, or leave it out to start a new one.`
  const own = found.taskChatId ? yield* store.chat(found.taskChatId) : undefined
  if (!own) return "continues: that task has no conversation of its own to go on in. Leave it out to start a new one."
  return { id: found.id, chat: own }
})

// zorel_start_task: checks, then the teammate's own chat. A teammate with wider access than the caller only
// works on the person's OK (delegating is not a way around one's own access).
const taskCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, args: Record<string, unknown>) {
  const { rt, chat, row, agent, step, finish } = ctx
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
  const checks = doneWhen(args.done_when)
  if (typeof checks === "string") return textResult(checks, true)
  const earlier = typeof args.continues === "string" && args.continues.trim() ? yield* earlierTask(ctx, target, args.continues.trim()) : undefined
  if (typeof earlier === "string") return textResult(earlier, true)
  // The same work already handed to the same teammate and still at work (a retried call): no second task chat.
  const open = yield* store.openTasks()
  const atWork = (id: string | null) => id === null || rt.workers.has(id) || open.some((t) => t.id === id)
  // Written on the board and not begun, it is this work's own entry; the caller's goal is not a hand-off to itself.
  const board = yield* store.plannedTasks(chat.id)
  const isSame = (t: { agentId: string; byAgentId: string | null; title: string }) => t.agentId === target.id && t.byAgentId === (agent?.id ?? null) && sameWork(t.title, taskTitle(task))
  const planned = earlier || self ? undefined : board.find(isSame)
  const same = earlier ? undefined : (yield* store.tasks({ open: true, chatId: chat.id, limit: 200 })).find((t) => isSame(t) && atWork(t.taskChatId) && !board.some((b) => b.id === t.id))
  if (same) return textResult(`${target.name} already has this task open (id ${same.id}). Continue when its result arrives.`)
  const full = yield* tooMany(ctx, earlier?.chat.id)
  if (full) return textResult(full, true)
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
  const made = yield* startTask(chat, agent, target, task, { reply, outside: row.outside, context: lender ? "" : yield* contextFor(ctx, earlier?.id ?? planned?.id), continues: earlier, turnId: row.id, requestId: row.requestId, planned: planned?.id, checks })
  tasked.set(row.id, new Set([...(tasked.get(row.id) ?? []), target.id]))
  yield* finish(s, "ok", `#/chat/${made.chatId}`)
  const later = ` Task id: ${made.id} (pass it as continues to go on with this same work later).`
  if (self) return textResult((reply ? "Started: you work on it in your own chat. Its answer comes back here as a message, and you continue then." : "Handed to yourself, in your own chat.") + later)
  return textResult((reply ? `Started: ${target.name} works on it in its own chat. Its answer comes back here as a message, and you continue then.` : `Handed to ${target.name}, in its own chat.`) + later)
})

// The files the agent works on, as they are now (null: the chat has no folder).
const filesNow = Effect.fnUntraced(function* ({ rt, chat, agent }: TurnToolCtx) {
  return yield* rt.workspace.snapshot(projectFor(chat, chat.projectId ? yield* rt.store.project(chat.projectId) : undefined, agent?.id ?? null))
})

// zorel_request_review (spec 053): a task whose report is a verdict. Checks in code: not itself, in this chat, a bounded
// number of rounds, never the same open review twice, and an approved subject is not reviewed again.
const reviewCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, args: Record<string, unknown>) {
  const { rt, chat, row, agent, step, finish } = ctx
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
  const tree = yield* filesNow(ctx)
  if (last?.verdict === "approved" && last.subjectHash === hash && last.tree === tree) return textResult(`${target.name} already approved exactly this (round ${last.round}). No new review needed.`)
  const sinceApproval = []
  for (const t of asked) {
    if (t.verdict === "approved") break
    sinceApproval.push(t)
  }
  const round = sinceApproval.length + 1
  if (round > MAX_REVIEW_ROUNDS) return textResult(`${target.name} has reviewed this ${MAX_REVIEW_ROUNDS} times without approving. Don't ask again: tell the person what is still open (zorel_ask_user).`, true)
  const open = yield* store.openTasks()
  const full = yield* tooMany(ctx)
  if (full) return textResult(full, true)
  let depth = 0
  for (let up = open.find((t) => t.id === chat.id); up?.taskOf; up = open.find((t) => t.id === up!.taskOf)) depth++
  if (depth >= MAX_TASK_DEPTH) return textResult("This is already a task inside a task: answer with what you have.", true)
  const s = yield* step(`Review by ${target.name}`, REVIEW_TOOL.name)
  const { chatId: id } = yield* startTask(chat, agent, target, `${focus ? `Check: ${focus}\n\n` : ""}${subject}`, { reply: true, outside: row.outside, review: { round, hash, tree }, turnId: row.id, requestId: row.requestId })
  tasked.set(row.id, new Set([...(tasked.get(row.id) ?? []), target.id]))
  yield* finish(s, "ok", `#/chat/${id}`)
  return textResult(`Review asked of ${target.name} (round ${round} of ${MAX_REVIEW_ROUNDS}). The verdict comes back here as a message, and you continue then. Until it says approved, don't call this work approved.`)
})

// What an agent handed out for a goal of its own in this chat (spec 058): since the goal, as nothing else ties them.
// Nothing while another goal of its is open here: they settle with the last one.
const partsOf = Effect.fnUntraced(function* ({ rt: { store }, chat }: TurnToolCtx, goal: Task) {
  if ((yield* store.plannedTasks(chat.id)).some((t) => t.id !== goal.id && t.agentId === goal.agentId && t.byAgentId === goal.agentId && t.outcome !== "blocked")) return []
  const all = [...(yield* store.tasks({ open: true, chatId: chat.id, limit: 200 })), ...(yield* store.tasks({ open: false, chatId: chat.id, limit: 200 }))]
  return all.filter((t) => t.byAgentId === goal.agentId && (t.taskChatId !== null || t.agentId !== goal.agentId) && (t.closed ? t.createdAt : t.updatedAt) >= goal.createdAt)
})

// Why a goal can't close yet; "" when it can. A part still at work, several parts nobody else checked as a whole, or files
// that changed after the check.
// shortcut: any change in the folder counts, another chat's too; tell them apart when teams share a folder at the same time.
const notYet = Effect.fnUntraced(function* (ctx: TurnToolCtx, goal: Task, parts: ReadonlyArray<Task>) {
  const { rt, chat } = ctx
  const { store, workspace, nameOf } = rt
  const team = yield* members(store, chat)
  const awaited = new Set((yield* store.openTasks({ chatId: chat.id })).map((t) => t.id))
  const working = parts.find((t) => t.taskChatId !== null && awaited.has(t.taskChatId))
  if (working) return `${nameOf(team.find((a) => a.id === working.agentId))} is still working on "${working.title}". Its result comes back here: close the goal then.`
  const made = parts.filter((t) => t.kind !== "review" && t.agentId !== goal.agentId && t.closed !== "dropped" && (t.taskChatId !== null || t.outcome !== null || t.closed !== null))
  const makers = new Set(made.map((t) => t.agentId))
  // Work sent back by a mention is a new task here, as a mention has no `continues`: a teammate's mentions are one part.
  const several = new Set(made.map((t) => (t.taskChatId ? t.id : t.agentId))).size > 1
  const [last] = (yield* store.reviewsAsked(chat.id, goal.agentId)).filter((t) => t.createdAt >= goal.createdAt)
  const needed = several && (makers.size > 1 || team.some((a) => a.id !== goal.agentId && !makers.has(a.id)))
  if (last ? last.verdict !== "approved" : needed)
    return `${last ? "The last review didn't approve it" : "This goal had several parts and no teammate reviewed the result"}. Ask for a review of the whole (zorel_request_review), then close it. If no more rounds are left, set the goal to waiting and tell the user what is still open: they can close it in Tasks.`
  const now = last?.tree ? yield* filesNow(ctx) : null
  if (!last?.tree || !now || !chat.projectId) return ""
  const changed = (yield* workspace.changes(chat.projectId, last.tree, now)).map((f) => f.path)
  return changed.length ? `These files changed after the approval: ${changed.slice(0, 10).join(", ")}${changed.length > 10 ? ` and ${changed.length - 10} more` : ""}. Ask for a review of what changed (zorel_request_review), then close it.` : ""
})

// zorel_task (spec 027): the plan of this chat. Create for anyone in it; retitle or close only the tasks of this chat.
const boardTaskCall = Effect.fnUntraced(function* (ctx: TurnToolCtx, args: Record<string, unknown>) {
  const { rt, chat, row, agent } = ctx
  const { store, nameOf } = rt
  const all = visibleTo(yield* store.agents(), [...chat.agentIds, ...(yield* crewIds(store, chat.projectId))])
  const title = typeof args.title === "string" ? taskTitle(args.title) : ""
  const items = doneWhen(args.done_when)
  if (typeof items === "string") return textResult(items, true)
  if (args.action === "create") {
    if (!title) return textResult("Give the task a title.", true)
    const who = args.agent === undefined ? agent : findAgent(all, args.agent)
    if (!who) return textResult(args.agent === undefined ? "Name the agent (id or @handle)." : `No agent "${String(args.agent)}" here. Find one with zorel_list_agents.`, true)
    if (who.id !== agent?.id && !chat.agentIds.includes(who.id)) return textResult(`${who.name} isn't in this chat. Suggest the user add them here, or keep the task for yourself.`, true)
    if (!items.length && who.id === agent?.id && chat.agentIds.length > 1) return textResult("Say what counts as done: done_when, 1 to 8 short items you can prove.", true)
    const made = yield* store.createTask({ chatId: chat.id, taskChatId: null, agentId: who.id, byAgentId: agent?.id ?? null, title, requestId: row.requestId })
    if (items.length) yield* store.editChecks(made.id, (had) => addChecks(had, items))
    yield* tasksChanged
    return textResult(JSON.stringify({ id: made.id, title: made.title, agent: nameOf(who) }))
  }
  if (args.action === "list") {
    const names = yield* members(store, chat)
    return textResult(boardText(yield* store.tasks({ open: true, chatId: chat.id, limit: 50 }), (id) => nameOf(names.find((a) => a.id === id)), Date.now(), new Set((yield* store.openApprovals()).map((a) => a.chatId))) || "Nothing is open on this chat's board.")
  }
  const task = typeof args.task === "string" ? (yield* store.task(args.task)) : undefined
  // Its own agent marks it, also from the task's chat; so does whoever handed it out, having checked.
  if (args.action === "check" && task && [task.chatId, task.taskChatId].includes(chat.id) && agent && [task.agentId, task.byAgentId].includes(agent.id)) {
    const n = Number(args.item)
    const proof = typeof args.proof === "string" ? args.proof.replace(/\s+/g, " ").trim() : ""
    const item = task.checks[n - 1]
    if (!item) return textResult(task.checks.length ? `item: its number, 1 to ${task.checks.length}.` : "This task has no done_when list.", true)
    if (!proof || proof.length > PROOF_MAX) return textResult(`proof: what shows it (the test that passed, the file, the link), up to ${PROOF_MAX} characters.`, true)
    const checks = yield* store.editChecks(task.id, (had) => had.map((c, i) => (i === n - 1 ? { ...c, proof } : c)))
    if (!item.proof) yield* store.chainProgress(task.chatId)
    yield* tasksChanged
    const left = unproven(checks)
    return textResult(left ? `Marked. Without proof yet: ${left}` : "Marked. Every item has its proof.")
  }
  if (!task || task.chatId !== chat.id) return textResult("No task with that id in this chat. Make one with action create.", true)
  if (args.action === "update") {
    const status = args.status === "waiting" || args.status === "open" ? args.status : undefined
    if (!title && !status && !items.length) return textResult("Give the new title, more done_when items, or a status: open or waiting.", true)
    if (status && task.taskChatId) return textResult("This task is a hand-off: its report says how it stands.", true)
    if (title) yield* store.setTaskTitle(task.id, title)
    if (items.length) yield* store.editChecks(task.id, (had) => addChecks(had, items))
    if (status) yield* store.setTaskOutcome(task.id, status === "waiting" ? "blocked" : null)
    yield* tasksChanged
    return textResult(JSON.stringify({ id: task.id, ...(title && { title }), ...(status && { status }), ...(items.length && { done_when: items }) }))
  }
  if (args.action === "close") {
    // A hand-off's report says how it stands (its agent's "Status:" line); it closes with the goal it was for.
    if (task.taskChatId) return textResult("This task is a hand-off: its report says how it stands, and it closes with your goal. Retitle it or leave it open.", true)
    const left = unproven(task.checks)
    if (left) return textResult(`Not done yet, without proof: ${left}. Mark each with action check once it's true.`, true)
    const goal = task.agentId === agent?.id && task.byAgentId === agent.id
    const parts = goal ? yield* partsOf(ctx, task) : []
    const why = goal ? yield* notYet(ctx, task, parts) : ""
    if (why) return textResult(why, true)
    const unbegun = new Set((yield* store.plannedTasks(chat.id)).map((t) => t.id))
    for (const t of parts) {
      if (t.closed || (t.taskChatId !== null && rt.workers.has(t.taskChatId))) continue // handed over for good, and still at work
      if (t.taskChatId === null && t.outcome === null && !unbegun.has(t.id)) continue // a mention's, still at work
      yield* store.setTaskClosed(t.id, t.outcome === "blocked" || (t.taskChatId === null && t.outcome === null) ? "dropped" : "done")
    }
    yield* store.setTaskClosed(task.id, "done")
    yield* store.chainProgress(chat.id)
    yield* tasksChanged
    return textResult(JSON.stringify({ id: task.id, closed: "done" }))
  }
  return textResult("Use action list, create, check, update or close.", true)
})

export const tasks: TurnToolModule = {
  defs: [TASK_TOOL, REVIEW_TOOL, TASK_BOARD_TOOL],
  handle: (ctx, name, args) => (name === TASK_TOOL.name ? taskCall(ctx, args) : name === REVIEW_TOOL.name ? reviewCall(ctx, args) : boardTaskCall(ctx, args))
}
