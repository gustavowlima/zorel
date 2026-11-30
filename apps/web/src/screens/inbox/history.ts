// What the inbox's history shows (GPUI inbox.rs `history`): today's closed tasks and the requests that expired today,
// newest first; the unread ones are those after the "Mark all as read" of this session.
import { t } from "@zorel/i18n"
import { chatTitle } from "../../shell/labels"
import { receiptTitle, workChat } from "../../shell/rules"
import type { Agent, Approval, Chat, Task } from "../../shell/types"
import { agentName } from "../../shell/labels"

export interface Past {
  key: string
  title: string
  meta: string
  at: number
  agentId: string | null
  chatId: string
}

/** Midnight of the day `now` is in, local time. */
export const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0)

export function history(closed: readonly Task[], expired: readonly Approval[], agents: readonly Agent[], chats: readonly Chat[], now: number): Past[] {
  const today = startOfDay(now)
  const past: Past[] = []
  for (const task of closed) {
    if (task.closedAt === null || task.closedAt < today) continue
    const agent = agentName(agents, task.agentId)
    past.push({
      key: `past-task-${task.id}`,
      title: task.closed === "dropped" ? t("notifications.dropped", { title: task.title }) : t("notifications.finished", { agent, title: task.title }),
      meta: `# ${task.chatTitle}`,
      at: task.closedAt,
      agentId: task.agentId,
      chatId: workChat(task)
    })
  }
  for (const a of expired) {
    if (a.expiresAt < today) continue
    const chat = chats.find((c) => c.id === a.chatId)
    past.push({
      key: `past-expired-${a.id}`,
      title: t("notifications.expired", { agent: agentName(agents, a.agentId) }),
      meta: [chat ? `# ${chatTitle(chat)}` : "# ", receiptTitle(a)].join(" · "),
      at: a.expiresAt,
      agentId: a.agentId,
      chatId: a.chatId
    })
  }
  return past.sort((a, b) => b.at - a.at)
}
