// The rows of what an agent did, for the list under a reply's folded line (chat-message.tsx). Thoughts and replies are
// not steps the person sees; each other step is one row with its status.
import type { Message } from "@zorel/contracts"
import type { WorkStep } from "@zorel/contracts/events"
import { savedTitle } from "./view.ts"

export type Row = { key: string; title: string; status: string }

export const liveRows = (steps: ReadonlyArray<WorkStep>): Row[] => steps.map((s) => ({ key: s.id, title: s.title || s.detail, status: s.status }))
export const savedRows = (m: Pick<Message, "steps">): Row[] =>
  m.steps.flatMap((s, i) => (s.tool === "thought" || s.tool === "reply" ? [] : [{ key: String(i), title: savedTitle(s), status: s.status }]))
