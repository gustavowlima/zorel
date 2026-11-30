// Settings › Processes: what runs in the background, as lines; Zorel's use over the last 24 hours and by part. Ported
// from apps/desktop/src/screens/settings/processes.rs.
import { t } from "@zorel/i18n"
import type { ProcessList, UsageSample } from "../types"

export const DAY_MS = 24 * 60 * 60 * 1000
/** How often the list is read again while the section shows. */
export const LIST_EVERY_MS = 5_000
/** How often the 24-hour history is read again (the engine adds a reading every 5 minutes). */
export const HISTORY_EVERY_MS = 60_000

/** Where a process's line opens: its chat, its server's page, or Settings › Connectors. */
export type OpenTarget = { kind: "chat"; id: string } | { kind: "url"; url: string } | { kind: "connectors" }

/** What a line's quiet button does. */
export type LineAction =
  | { kind: "stopTurn"; chatId: string }
  | { kind: "stopServer"; pid: number }
  | { kind: "closeTerminal"; chatId: string; id: string }
  | { kind: "closeSession"; key: string }
  | { kind: "disconnect"; id: string }

/** What one process line shows: its name, whose it is, its use (none: "–"), where it opens, and its action. */
export interface ProcessLine {
  key: string
  title: string
  detail: string
  usage: { cpu: number; memory: number } | undefined
  open: OpenTarget | undefined
  action: { act: LineAction; label: string; id: string }
  nested: boolean
}

/** What the lines are named from: the chats, agents and projects the engine's list only gives ids of. */
export interface Names {
  /** The agents working now: a chat's status, in the order of their chats. */
  turns: ReadonlyArray<{ chatId: string; label: string }>
  chatTitle: (id: string) => string | undefined
  agentName: (id: string | null) => string
  projectName: (id: string) => string | undefined
  /** The age of a moment ("5m"), for a session's last use. */
  age: (at: number) => string
}

/** Whether a link may open here: web addresses only. */
export const webLink = (url: string): boolean => /^https?:\/\//i.test(url.trim())

const hidden = () => t("processes.hiddenChat")

/** One list, "Running now · N": the turns, servers, shells, sessions and connections in that order. */
export function processLines(list: ProcessList, names: Names): ProcessLine[] {
  const chat = (id: string) => names.chatTitle(id) ?? hidden()
  // A server belongs to its one chat, or to its project when several chats use the folder.
  const ownerOf = (chatIds: readonly string[], project: string | null): string =>
    chatIds.length === 1 ? chat(chatIds[0]!) : ((project !== null ? names.projectName(project) : undefined) ?? t("common.general"))
  const turns = [...names.turns].sort((a, b) => (a.chatId < b.chatId ? -1 : a.chatId > b.chatId ? 1 : 0))
  return [
    ...turns.map<ProcessLine>((turn) => ({
      key: `turn-${turn.chatId}`,
      title: turn.label,
      detail: chat(turn.chatId),
      usage: undefined, // a turn runs in its session
      open: { kind: "chat", id: turn.chatId },
      action: { act: { kind: "stopTurn", chatId: turn.chatId }, label: t("processes.stopTurn"), id: `stop-turn-${turn.chatId}` },
      nested: false
    })),
    ...list.servers.map<ProcessLine>((s) => {
      const ports = s.ports.map((p) => `:${Math.trunc(p)}`).join(" ")
      const first = s.ports[0]
      return {
        key: `server-${s.pid}`,
        title: s.command,
        detail: `${ownerOf(s.chatIds, s.projectId)} · ${s.folder} ${ports}`,
        usage: { cpu: s.cpu, memory: s.memory },
        open: first === undefined ? undefined : { kind: "url", url: `http://localhost:${Math.trunc(first)}` },
        action: { act: { kind: "stopServer", pid: s.pid }, label: t("processes.stop"), id: `stop-${s.pid}` },
        nested: s.nested
      }
    }),
    ...list.terminals.map<ProcessLine>((x) => ({
      key: `terminal-${x.id}`,
      title: x.label ?? t("processes.shell", { n: x.n }),
      detail: `${chat(x.chatId)} · ${x.busy ? t("processes.busy") : t("processes.idle")}`,
      usage: { cpu: x.cpu, memory: x.memory },
      open: { kind: "chat", id: x.chatId },
      action: { act: { kind: "closeTerminal", chatId: x.chatId, id: x.id }, label: t("processes.close"), id: `close-terminal-${x.id}` },
      nested: false
    })),
    ...list.sessions.map<ProcessLine>((s) => ({
      key: `session-${s.key}`,
      title: t("processes.session", { agent: names.agentName(s.agentId), harness: s.provider }),
      detail: `${chat(s.chatId)} · ${t("processes.usedAgo", { age: names.age(s.usedAt) })}`,
      usage: { cpu: s.cpu, memory: s.memory },
      open: { kind: "chat", id: s.chatId },
      action: { act: { kind: "closeSession", key: s.key }, label: t("processes.close"), id: `close-${s.key}` },
      nested: false
    })),
    ...list.connections.map<ProcessLine>((c) => ({
      key: `connection-${c.id}`,
      title: c.name,
      detail: c.local ? t("processes.localConnection") : t("processes.remoteConnection"),
      usage: c.local ? { cpu: c.cpu, memory: c.memory } : undefined, // a remote connection has none here
      open: { kind: "connectors" },
      action: { act: { kind: "disconnect", id: c.id }, label: t("processes.disconnect"), id: `disconnect-${c.id}` },
      nested: false
    }))
  ]
}

interface DayPoint {
  at: number
  memory: number
  cpu: number
}

/** The last 24 hours: the engine's readings, closed by the reading now so the line reaches "now"; the memory scale's
 *  top is the peak with 15% of air (64 MB at least). */
export function daySamples(history: readonly UsageSample[], now: ProcessList["usage"], at: number): { points: DayPoint[]; peak: number; top: number } {
  const points: DayPoint[] = history.filter((s) => at - s.at <= DAY_MS).map((s) => ({ at: s.at, memory: s.memory, cpu: s.cpu }))
  points.push({ at, memory: now.memory, cpu: now.cpu })
  const peak = points.reduce((m, p) => Math.max(m, p.memory), 0)
  return { points, peak, top: Math.max(peak * 1.15, 64 * 1024 * 1024) }
}

type PartId = ProcessList["usage"]["parts"][number]["id"]

/** The chart series each part takes (the token's index: "--color-series-N"). */
export const PART_SERIES: Record<PartId, number> = { app: 1, server: 2, agents: 3, terminals: 4, connections: 5, other: 6 }

/** Where Zorel's memory goes: the parts that use memory, with their shares; none when nothing does. */
export function usageSplit(usage: ProcessList["usage"]): { parts: Array<{ id: PartId; memory: number; share: number }>; total: number } | undefined {
  const parts = usage.parts.filter((p) => p.memory > 0)
  const total = parts.reduce((sum, p) => sum + p.memory, 0)
  return total > 0 ? { parts: parts.map((p) => ({ id: p.id, memory: p.memory, share: p.memory / total })), total } : undefined
}
