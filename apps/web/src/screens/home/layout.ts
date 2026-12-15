// Home's blocks in the person's order: what shows, what is hidden, and the moves the customize dialog makes. Pure.
export const BLOCKS = ["needsYou", "working", "tasks", "artifacts", "brief", "resume", "start"] as const
export type Block = (typeof BLOCKS)[number]

/** The saved order cleaned up: unknown ids dropped, blocks it has never seen appended in their default place. */
export function orderOf(saved: readonly string[]): Block[] {
  const known = saved.filter((id): id is Block => (BLOCKS as readonly string[]).includes(id))
  return [...new Set([...known, ...BLOCKS])]
}

/** The blocks to show, in order. */
export const visible = (saved: readonly string[], hidden: readonly string[]): Block[] => orderOf(saved).filter((id) => !hidden.includes(id))
