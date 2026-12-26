// What the inbox's history shows, newest first, for the last week: closed tasks, requests that expired and the diary of
// what stopped and went on (spec 059).
import { formatTime, t } from "@zorel/i18n"
import { chatTitle } from "../../shell/labels"
import { receiptTitle, workChat } from "../../shell/rules"
import type { Agent, Approval, Chat, DiaryEntry, Task } from "../../shell/types"
import { agentName } from "../../shell/labels"
import { m, why } from "./messages"

export interface Past {
  key: string
  title: string
  meta: string
  at: number
  agentId: string | null
  chatId: string
  /** It stopped until the person does something. */
  needsYou?: boolean
}

const DAYS = 7

/** One line of the diary, in words. A kind from a newer engine isn't shown. */
function diaryTitle(entry: DiaryEntry, agent: string, now: number): string | undefined {
  const because = why(entry.reason)
  if (entry.kind === "work.again") return m("again", { agent })
  if (entry.kind === "work.stopped") return m("stopped", { why: because })
  if (entry.kind !== "work.failed") return undefined
  if (entry.next !== null) return m("failedNext", { agent, why: because, time: formatTime(entry.next, now) })
  return m(entry.needsYou ? "failedYou" : "failed", { agent, why: because })
}

/** Midnight of the day `now` is in, local time. */
export const startOfDay = (now: number) => new Date(now).setHours(0, 0, 0, 0)

export function history(closed: readonly Task[], expired: readonly Approval[], diary: readonly DiaryEntry[], agents: readonly Agent[], chats: readonly Chat[], now: number): Past[] {
  const since = startOfDay(now) - (DAYS - 1) * 86_400_000
  const past: Past[] = []
  for (const task of closed) {
    if (task.closedAt === null || task.closedAt < since) continue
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
    if (a.expiresAt < since) continue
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
  for (const entry of diary) {
    if (entry.at < since) continue
    const title = diaryTitle(entry, agentName(agents, entry.agentId), now)
    const chat = chats.find((c) => c.id === entry.chatId)
    if (title) past.push({ key: `past-diary-${entry.id}`, title, meta: chat ? `# ${chatTitle(chat)}` : "", at: entry.at, agentId: entry.agentId, chatId: entry.chatId, needsYou: entry.needsYou })
  }
  return past.sort((a, b) => b.at - a.at)
}
