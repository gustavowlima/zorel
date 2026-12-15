// Home's blocks in the person's order: what shows, what is hidden, and the moves the customize dialog makes. Pure.
export const BLOCKS = ["needsYou", "working", "tasks", "artifacts", "brief", "resume", "start"] as const
export type Block = (typeof BLOCKS)[number]

/** The saved order cleaned up: unknown ids dropped, blocks it has never seen appended in their default place. */
export function orderOf(saved: readonly string[]): Block[] {
  const known = saved.filter((id): id is Block => (BLOCKS as readonly string[]).includes(id))
  return [...new Set([...known, ...BLOCKS])]
}

/** Moves a block one place up (-1) or down (1); the ends stay put. */
export function move(order: readonly Block[], id: Block, by: -1 | 1): Block[] {
  const from = order.indexOf(id)
  const to = from + by
  if (from < 0 || to < 0 || to >= order.length) return [...order]
  const next = [...order]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** The blocks to show, in order. */
export const visible = (saved: readonly string[], hidden: readonly string[]): Block[] => orderOf(saved).filter((id) => !hidden.includes(id))
