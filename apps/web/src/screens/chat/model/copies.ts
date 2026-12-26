// Agents working in a copy of their own (spec 016; GPUI `agents/copies.rs`): an agent that edited the same git project at the
// same time got a worktree on its own branch. A copy waits while its owner's turn runs in the chat, so the person is asked
// only once the work is done.
export interface Copy {
  agentId: string
  name: string
  branch: string
}

/** The copies to show now: each agent's, except those whose agent still works here and those about to join the project by themselves, by name. */
export function shownCopies(worktrees: Readonly<Record<string, { branch: string; ready?: boolean | undefined }>>, working: ReadonlyArray<string>, nameOf: (agentId: string) => string): Copy[] {
  return Object.entries(worktrees)
    .filter(([agentId, wt]) => !wt.ready && !working.includes(agentId))
    .map(([agentId, wt]) => ({ agentId, name: nameOf(agentId), branch: wt.branch }))
    .sort((a, b) => a.name.localeCompare(b.name))
}
