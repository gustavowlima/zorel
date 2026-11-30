// A new routine's checklist and what its delivery still waits for (crates/zorel-model routines/draft.rs): the first thing
// the routine still misses, in the order the checklist names it. The words belong to the screen.
import type { Problem } from "./model"

export type Pick = "page" | "chat"

/** What the delivery waits for before Save or Create: a page to keep up to date, or the chat the runs happen in. */
export function missingPick(channels: readonly string[], page: string | null | undefined, runIn: string, runChat: string | null | undefined): Pick | undefined {
  if (channels.includes("page") && !page) return "page"
  if (runIn === "chat" && !runChat) return "chat"
  return undefined
}

export type Todo =
  | { kind: "destination" }
  | { kind: "name" }
  | { kind: "agent" }
  | { kind: "past" }
  | { kind: "pick"; pick: Pick }
  | { kind: "pickDay" }
  | { kind: "step"; node: string; field: string | undefined; message: string }
  | { kind: "other"; message: string }

export interface Checklist {
  adding: boolean
  name: string
  agent: string
  triggerOn: string
  /** A once trigger whose time is already gone. */
  past: boolean
  pick: Pick | undefined
  /** The first problem the steps' rules find, if any. */
  problem: Problem | null
}

export function firstTodo(c: Checklist): Todo | undefined {
  if (c.adding) return { kind: "destination" }
  if (c.name.trim() === "") return { kind: "name" }
  if (c.agent === "") return { kind: "agent" }
  if (c.past) return { kind: "past" }
  if (c.pick) return { kind: "pick", pick: c.pick }
  const p = c.problem
  if (!p) return undefined
  if (p.node === "trigger" && p.field === "cron" && c.triggerOn === "schedule") return { kind: "pickDay" }
  if (p.node !== undefined) return { kind: "step", node: p.node, field: p.field, message: p.message }
  return { kind: "other", message: p.message }
}
