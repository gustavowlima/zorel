// "Pick up where you left off": the chats to offer again, and the agents worth asking first. Pure, so it tests alone.
import { workChat, isYours } from "../../shell/rules"
import type { Agent, Chat, Statuses, Task, Approval } from "../../shell/types"

export const lastActivity = (chat: Chat, updatedAt: number | undefined) => Math.max(chat.createdAt, chat.lastAt ?? 0, updatedAt ?? 0)

/** The most recent chats to continue: top level only, and not those already shown as waiting on you or working. */
export function resumable(chats: readonly Chat[], statuses: Statuses, limit = 3): Chat[] {
  const idle = (chat: Chat) => !chat.parentId && !["waiting", "running"].includes(statuses.get(chat.id)?.state ?? "")
  return chats
    .filter(idle)
    .sort((a, b) => lastActivity(b, statuses.get(b.id)?.updatedAt) - lastActivity(a, statuses.get(a.id)?.updatedAt))
    .slice(0, limit)
}

/** Remove work represented elsewhere before taking the most recent conversations. */
export function recentWork(chats: readonly Chat[], statuses: Statuses, tasks: readonly Task[], approvals: readonly Approval[], limit: number) {
  const waiting = new Set(approvals.map((a) => a.chatId))
  const taskChats = new Set(tasks.map(workChat))
  const talks = resumable(chats.filter((c) => !taskChats.has(c.id) && !waiting.has(c.id)), statuses, limit)
  const doing = tasks.filter((task) => {
    const id = workChat(task)
    const state = statuses.get(id)?.state
    return !isYours(task) && !waiting.has(id) && state !== "running" && state !== "waiting"
  })
  return { talks, doing }
}

/** The agents to offer as one-tap starts: the ones with the most recent chats first, then the rest in list order. */
export function askFirst(agents: readonly Agent[], chats: readonly Chat[], limit = 2): Agent[] {
  const lastOf = (agent: Agent) => Math.max(0, ...chats.filter((c) => c.agentIds?.includes(agent.id)).map((c) => c.lastAt ?? c.createdAt))
  return [...agents].sort((a, b) => lastOf(b) - lastOf(a)).slice(0, limit)
}

/** The next meeting that has not started and begins within two days: what an agenda suggestion is made for. */
export function upcomingMeeting<M extends { kind: string; start: number }>(items: readonly M[], now: number): M | undefined {
  return items.filter((i) => i.kind === "meeting" && i.start > now && i.start - now <= 2 * 86_400_000).sort((a, c) => a.start - c.start)[0]
}
