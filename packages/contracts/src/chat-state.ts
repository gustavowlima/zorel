// One chat as a screen draws it: its event stream (snapshot first, then live events) folded into a view state. Pure,
// so the web and the phone fold the same way; reconnecting subscribes again and the next snapshot replaces the state.
import type { Approval, ApprovalOutcome, ChainStop, ChatEvent, ChatStatus, WorkStep } from "./events"
import type { Message, Switch } from "./index"

// What a turn is thinking (the engine's reasoning words, when it shows them): the words so far, whether it thinks now
// (and since when) and how long it thought over its finished stretches. A stretch ends at the reply's next text or step.
export interface Thinking {
  readonly text: string
  readonly now: boolean
  readonly since: number
  readonly took: number
}
export interface LiveTurn {
  readonly turnId: string
  readonly agentId: string | null
  readonly model: string
  readonly text: string
  readonly steps: ReadonlyArray<WorkStep>
  // Where the live text stood when each step began (by step id), so the reply is laid out text, steps, text… as it
  // happens. Steps found in a snapshot (a reload mid-turn) have none: they go after the text.
  readonly stepAt: Readonly<Record<string, number>>
  readonly startedAt: number
  readonly thinking: Thinking
  readonly paused?: boolean // cut by "Pause all agents": it goes on from here at Resume
}
const quiet: Thinking = { text: "", now: false, since: 0, took: 0 }
// Things that happen between messages and aren't stored as messages (this session only).
export type Note =
  | { readonly at: number; readonly kind: "handoff"; readonly from: string | null; readonly to: ReadonlyArray<string>; readonly via: "mention" | "send_message" | "start_task" | "reply" | "limit" | "route"; readonly reason?: string | undefined; readonly stop?: ChainStop | undefined }
  // What an agent set to "saves on its own" kept after the chat, with the ids to undo it.
  | { readonly at: number; readonly kind: "remembered"; readonly memories: ReadonlyArray<{ readonly id: string; readonly scope: string; readonly text: string }> }
  // A failover move in the running turn; once the reply is saved, the message carries it instead.
  | { readonly at: number; readonly kind: "failover"; readonly turnId: string; readonly switch: Switch }
  // The turn goes on after a dropped connection (spec 046) or a server restart (spec 047); session only, like handoffs.
  | { readonly at: number; readonly kind: "continuing" | "resumed"; readonly turnId: string }
  // An agent moved to a worktree of its own (spec 016): another agent was editing the folder.
  | { readonly at: number; readonly kind: "worktree"; readonly agentId: string; readonly branch: string }
export interface Receipt {
  readonly approval: Approval
  readonly outcome: ApprovalOutcome
  readonly reason?: string | null // what the person said with it (a change asked of a proposal)
  readonly at?: number
  readonly personId?: string | null // who decided, when known
}
export interface ChatState {
  readonly ready: boolean
  readonly messages: ReadonlyArray<Message>
  readonly hasOlder?: boolean // earlier messages since the summary wait on the server (`GET /api/chats/:id/messages?before=`)
  readonly pending: number // turns queued or running
  readonly lives: ReadonlyArray<LiveTurn> // the replies being written now, in the order they started (spec 016: several)
  readonly approvals: ReadonlyArray<Approval>
  readonly receipts: ReadonlyArray<Receipt>
  readonly notes: ReadonlyArray<Note>
  readonly status: ChatStatus | null
}

export const emptyChat: ChatState = { ready: false, messages: [], pending: 0, lives: [], approvals: [], receipts: [], notes: [], status: null }

// The agents whose turns run in a chat now. With two or more, the status lists them in agentIds; with one, it names
// it as agentId. A client hides an agent's copy (spec 016) while that agent works, and shows it once its turn ends.
export const workingAgents = (status: ChatStatus | null): ReadonlyArray<string> => {
  if (status?.state !== "running" && status?.state !== "waiting") return []
  if (status.agentIds?.length) return status.agentIds
  return status.agentId ? [status.agentId] : []
}

// One live reply changed (by its turn); the others stay as they are.
const onLive = (s: ChatState, turnId: string, f: (live: LiveTurn) => LiveTurn): ChatState =>
  s.lives.some((l) => l.turnId === turnId) ? { ...s, lives: s.lives.map((l) => (l.turnId === turnId ? f(l) : l)) } : s
const withStep = (live: LiveTurn, step: WorkStep): LiveTurn => ({
  ...live,
  steps: [...live.steps.filter((s) => s.id !== step.id), step],
  stepAt: step.id in live.stepAt ? live.stepAt : { ...live.stepAt, [step.id]: live.text.length }
})
// The reply's text or a step came: the thinking before it is over (its time goes into `took`).
const doneThinking = (live: LiveTurn, at: number): LiveTurn =>
  live.thinking.now ? { ...live, thinking: { ...live.thinking, now: false, took: live.thinking.took + at - live.thinking.since } } : live

export function reduceChat(s: ChatState, e: ChatEvent, now: () => number = Date.now): ChatState {
  switch (e._tag) {
    case "snapshot": {
      const snap = e.snapshot
      return {
        ready: true,
        messages: snap.messages,
        ...(snap.hasOlder && { hasOlder: true }),
        pending: snap.turns.length,
        lives: snap.turns
          .filter((x) => x.state === "running" || snap.partial.some((p) => p.turnId === x.id))
          .map((running) => ({
            ...(running.state === "queued" && { paused: true }),
            turnId: running.id,
            agentId: running.agentId,
            model: running.model,
            text: snap.partial.find((p) => p.turnId === running.id)?.text ?? "",
            steps: snap.steps.filter((x) => x.turnId === running.id),
            stepAt: {},
            startedAt: running.startedAt ?? now(),
            thinking: quiet
          })),
        approvals: snap.approvals,
        receipts: snap.decided ?? [],
        notes: [],
        status: snap.status
      }
    }
    case "message":
      return s.messages.some((m) => m.id === e.message.id) ? s : { ...s, messages: [...s.messages, e.message] }
    case "queued":
      if (s.lives.some((l) => l.turnId === e.turn.id)) return onLive(s, e.turn.id, (l) => ({ ...doneThinking(l, now()), paused: true, steps: l.steps.filter((x) => x.status !== "running" && x.status !== "waiting") }))
      return { ...s, pending: s.pending + 1 }
    case "turn-started":
      if (s.lives.some((l) => l.turnId === e.turn.id && l.paused)) return onLive(s, e.turn.id, (l) => ({ ...l, paused: false, startedAt: e.turn.startedAt ?? now() }))
      return { ...s, lives: [...s.lives.filter((l) => l.turnId !== e.turn.id), { turnId: e.turn.id, agentId: e.turn.agentId, model: e.turn.model, text: "", steps: [], stepAt: {}, startedAt: e.turn.startedAt ?? now(), thinking: quiet }] }
    case "reasoning":
      // Words keep the thinking going; the first one since the last text or step starts a new stretch.
      return onLive(s, e.turnId, (l) => ({ ...l, thinking: { text: l.thinking.text + e.delta, now: true, since: l.thinking.now ? l.thinking.since : now(), took: l.thinking.took } }))
    case "text":
      return onLive(s, e.turnId, (l) => ({ ...doneThinking(l, now()), text: l.text + e.delta }))
    case "step-started":
    case "step-finished":
      return onLive(s, e.step.turnId, (l) => withStep(doneThinking(l, now()), e.step))
    case "approval":
      return { ...s, approvals: [...s.approvals.filter((a) => a.id !== e.approval.id), e.approval] }
    case "approval-resolved": {
      const approval = s.approvals.find((a) => a.id === e.approvalId)
      return { ...s, approvals: s.approvals.filter((a) => a.id !== e.approvalId), receipts: approval ? [...s.receipts, { approval, outcome: e.outcome, reason: e.reason, at: now() }] : s.receipts }
    }
    case "handoff":
      return { ...s, notes: [...s.notes, { at: now(), kind: "handoff", from: e.from, to: e.to, via: e.via, reason: e.reason, stop: e.stop }] }
    case "remembered":
      return { ...s, notes: [...s.notes, { at: now(), kind: "remembered", memories: e.memories }] }
    case "failover":
      // The turn starts over on the next route: drop what the failed one wrote.
      return { ...onLive(s, e.turnId, (l) => ({ ...l, model: e.switch.toModel, text: "", steps: [] })), notes: [...s.notes, { at: now(), kind: "failover", turnId: e.turnId, switch: e.switch }] }
    case "continuing":
    case "resumed":
      // A turn that is not running here (unknown or already over) gets no line.
      return s.lives.some((l) => l.turnId === e.turnId) ? { ...s, notes: [...s.notes, { at: now(), kind: e._tag, turnId: e.turnId }] } : s
    case "worktree":
      return { ...s, notes: [...s.notes, { at: now(), kind: "worktree", agentId: e.agentId, branch: e.worktree.branch }] }
    case "turn-completed":
    case "turn-failed":
    case "interrupted": {
      const message = e.message
      const messages = message && !s.messages.some((m) => m.id === message.id) ? [...s.messages, message] : s.messages
      const notes = s.notes.filter((n) => n.kind !== "failover" || n.turnId !== e.turn.id) // now on the message
      return { ...s, messages, notes, pending: Math.max(0, s.pending - 1), lives: s.lives.filter((l) => l.turnId !== e.turn.id) } // receipts stay: the saved reply shows what was decided in it
    }
    case "status":
      return { ...s, status: e.status, pending: e.status.state === "idle" ? 0 : s.pending }
    default:
      return s
  }
}
