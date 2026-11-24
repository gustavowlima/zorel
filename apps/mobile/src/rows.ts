// Pure helpers for the conversation rows of Início and Recentes (frames 02, 05): the short time at a row's right
// ("14:21", "ontem", "seg.", "12 nov.") and Recentes' three groups (waiting on you, working, earlier).
import type { Chat } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import { locale, t } from "@zorel/i18n"

const DAY = 86_400_000
const WEEK_DAYS = 6

const startOfDay = (at: number) => new Date(new Date(at).toDateString()).getTime()

// Today: the clock time; yesterday: the word; this week: the weekday; older: day and month.
export function rowTime(at: number | undefined, now = Date.now()): string {
  if (!at) return ""
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY)
  if (days <= 0) return new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(at)
  if (days === 1) return t("mobile.recent.yesterday")
  if (days <= WEEK_DAYS) return new Intl.DateTimeFormat(locale(), { weekday: "short" }).format(at)
  return new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(at)
}

export type RecentGroup = "waiting" | "working" | "earlier"
const GROUP_OF: Record<ChatStatus["state"], RecentGroup> = { waiting: "waiting", running: "working", failed: "earlier", idle: "earlier" }

// Recentes' sections, in order, each keeping the order it was given; empty ones are left out.
export function groupRecent(chats: ReadonlyArray<Chat>, statuses: Readonly<Record<string, ChatStatus>>): ReadonlyArray<{ id: RecentGroup; chats: Chat[] }> {
  const groups: Record<RecentGroup, Chat[]> = { waiting: [], working: [], earlier: [] }
  for (const c of chats) groups[GROUP_OF[statuses[c.id]?.state ?? "idle"]].push(c)
  return (["waiting", "working", "earlier"] as const).map((id) => ({ id, chats: groups[id] })).filter((g) => g.chats.length > 0)
}
