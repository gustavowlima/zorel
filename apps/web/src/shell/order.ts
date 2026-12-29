// The order the sidebar lists chats in: whose turn first, then recent activity, then where you placed them; a task
// waiting lifts onto its parent (the GPUI sidebar/order.rs, itself the web's sidebar-order.ts).
import type { Chat, ChatStatus, Statuses } from "./types"

/** Waiting for you, then working, then the rest. */
export function rank(status: ChatStatus | undefined): number {
  return status?.state === "waiting" ? 0 : status?.state === "running" ? 1 : 2
}

function lastActivity(chat: Chat, status: ChatStatus | undefined): number {
  return Math.max(chat.createdAt, chat.lastAt ?? 0, status?.updatedAt ?? 0)
}

/** One group's chats in sidebar order. */
export function ordered(chats: readonly Chat[], statuses: Statuses): Chat[] {
  const free = chats.filter((c) => c.position === null).sort((a, b) => lastActivity(b, statuses.get(b.id)) - lastActivity(a, statuses.get(a.id)))
  const placed = chats.filter((c) => c.position !== null).sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  // Array.sort is stable: the order above holds within each rank.
  return [...free, ...placed].sort((a, b) => rank(statuses.get(a.id)) - rank(statuses.get(b.id)))
}

/** Each chat's status with a task's "waiting for you" lifted onto its parent (the task itself isn't listed). */
export function lifted(chats: readonly Chat[], statuses: Statuses): Map<string, ChatStatus> {
  const out = new Map(statuses)
  for (const child of chats) {
    const status = statuses.get(child.id)
    if (!child.parentId || status?.state !== "waiting") continue
    if (out.get(child.parentId)?.state !== "waiting") out.set(child.parentId, { ...status, chatId: child.parentId })
  }
  return out
}

export type FaceState = "working" | "waiting" | "failed" | "idle"
const FACE_STATES: Record<ChatStatus["state"], FaceState> = { running: "working", waiting: "waiting", failed: "failed", idle: "idle" }
export const faceState = (status: ChatStatus | undefined): FaceState => (status ? FACE_STATES[status.state] : "idle")

/** Who a channel's second line shows: the agents at work, the one waiting for you, or the teammates its agent waits for. */
export function busyAgents(status: ChatStatus | undefined): string[] {
  if (!status || status.state === "failed") return []
  const ids = status.state === "idle" ? (status.waits ?? []).flatMap((w) => w.on) : status.state === "running" && status.agentIds?.length ? status.agentIds : [status.agentId]
  return [...new Set(ids)].filter((id): id is string => !!id)
}

/** Whether two id lists hold the same ids. */
export const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id) => b.includes(id))

/** What a drag shows: the dragged row moved next to the target (after it, or before). */
export interface Preview {
  group: string
  dragged: string
  target: string
  after: boolean
}

export function applyPreview(preview: Preview | undefined, group: string, ids: readonly string[]): string[] {
  if (!preview || preview.group !== group || !ids.includes(preview.dragged) || preview.target === preview.dragged) return [...ids]
  const rest = ids.filter((id) => id !== preview.dragged)
  const at = rest.indexOf(preview.target)
  rest.splice(at < 0 ? rest.length : at + (preview.after ? 1 : 0), 0, preview.dragged)
  return rest
}

/** Which gap between the blocks the pointer is at: 0 before the first, `blocks.length` after the last. */
export const dropAt = (blocks: ReadonlyArray<{ top: number; bottom: number }>, y: number): number => {
  const at = blocks.findIndex((b) => y < (b.top + b.bottom) / 2)
  return at < 0 ? blocks.length : at
}

/** The id one step up or down from `id` in `order`, as the preview that puts it there (Alt+arrow); undefined at an end. */
export function stepPreview(group: string, order: readonly string[], id: string, down: boolean): Preview | undefined {
  const at = order.indexOf(id)
  const target = order[at + (down ? 1 : -1)]
  return at < 0 || target === undefined ? undefined : { group, dragged: id, target, after: down }
}

/** The saved places order without unknown ids, each missing place inserted after the one before it in `defaults`. */
export function mergePlaces(saved: readonly string[], defaults: readonly string[]): string[] {
  const ids = saved.filter((id) => defaults.includes(id))
  defaults.forEach((id, i) => {
    if (ids.includes(id)) return
    const before = defaults.slice(0, i).reverse().map((p) => ids.indexOf(p)).find((p) => p >= 0)
    ids.splice(before === undefined ? 0 : before + 1, 0, id)
  })
  return ids
}

/**
 * What a group lists: the rows pinned, in the order they were, then up to `limit` of the rest. The others wait behind "Show
 * more", with the ones hidden by hand last. `must`: a row that shows whatever happens (it is open, or waits for you).
 */
export function listed(ids: readonly string[], { pinned, hidden, limit, must }: { pinned: readonly string[]; hidden: readonly string[]; limit: number; must: (id: string) => boolean }) {
  const top = pinned.filter((id) => ids.includes(id))
  const rest = ids.filter((id) => !top.includes(id) && !hidden.includes(id))
  const first = rest.filter((id, i) => i < limit || must(id))
  const tucked = ids.filter((id) => !top.includes(id) && hidden.includes(id))
  const kept = tucked.filter(must)
  return { pinned: top, rest: [...first, ...kept], more: [...rest.filter((id) => !first.includes(id)), ...tucked.filter((id) => !kept.includes(id))] }
}

/** Adds `key` to the set, or removes it when it was there. */
export const flip = (set: readonly string[], key: string): string[] => (set.includes(key) ? set.filter((k) => k !== key) : [...set, key])
/** Puts `key` in the set (`member`) or takes it out. */
export const setMember = (set: readonly string[], key: string, member: boolean): string[] =>
  member ? (set.includes(key) ? [...set] : [...set, key]) : set.filter((k) => k !== key)
