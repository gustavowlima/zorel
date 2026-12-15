// Home's blocks, top to bottom.
export const BLOCKS = ["suggestions", "needsYou", "working", "tasks", "artifacts", "brief", "resume"] as const
export type Block = (typeof BLOCKS)[number]
