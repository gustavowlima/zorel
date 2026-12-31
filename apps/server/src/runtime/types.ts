// The runtime's public interface: what the HTTP routes, routines, flows and tests call.
import type { Agent, Chat, Memory } from "@zorel/contracts"
import type { SelectionContext } from "@zorel/contracts/artifacts"
import type { AdminsOnly } from "@zorel/contracts"
import type { AgentOverride, Approval, ApprovalNotFound, ApprovalOutcome, ChatEvent, ChatNeedsAgent, ChatNotFound, ChatStatus } from "@zorel/contracts/events"
import type { Effect, Stream } from "effect"
import type { ApprovalAbout } from "./approval-words"
import type { ArtifactPorts } from "../turn-tools/context"
import type { PartJoined } from "./core"
import type { Waits } from "./waits"

export interface SendInput {
  readonly chatId: string
  readonly clientId: string
  readonly text: string
  readonly model?: string | undefined
  readonly attachmentIds?: ReadonlyArray<string> | undefined
  readonly artifact?: SelectionContext | undefined // the artifact open beside the chat (spec 044), kept for the turn's tools
}

// What a routine run's message marks on its turn (routines.ts): `automatic` counts the turn against the hourly cap; `quiet`
// ends the turn without a message when its reply is NOTHING_TO_REPORT, and then `promptId` (the run's prompt, the message
// that started it) is hidden from the chat. Null promptId: not a quiet run.
export type TurnMark = { readonly automatic: boolean; readonly quiet: boolean; readonly promptId: string | null; readonly personId: string | null }

// A turn that ended. messageId is null only for a quiet turn (no reply was saved).
export type FinishedTurn = { readonly turnId: string; readonly chatId: string; readonly clientId: string | null; readonly state: "completed" | "failed" | "interrupted"; readonly messageId: string | null; readonly error: string | null; readonly cost: number | null; readonly quiet: boolean }

export interface RuntimeService {
  // The live core (live/service.ts) registers the artifact tools' ports here; the returned function takes them back.
  readonly attachArtifactPorts: (ports: ArtifactPorts) => () => void
  // opts.outside (spec 011): the text came from outside (a webhook or a watched connector); its turns run at "ask".
  // Server-only: no RPC field sets it. opts.run: a routine run's message (see TurnMark).
  readonly send: (input: SendInput, opts?: { readonly outside?: boolean; readonly personId?: string; readonly run?: Omit<TurnMark, "promptId"> }) => Effect.Effect<{ turnId: string }, ChatNotFound | ChatNeedsAgent>
  // Corrects the agent mid-turn when the engine supports it (Codex); otherwise queues it like `send`.
  readonly steer: (chatId: string, text: string, attachmentIds?: ReadonlyArray<string>, personId?: string) => Effect.Effect<{ readonly joined: boolean }, ChatNotFound>
  readonly interrupt: (chatId: string, turnId?: string) => Effect.Effect<void>
  // Long work left running (spec 063): the person stops one, and its agent is told; or a chat's all go, with nobody called.
  readonly stopWait: (id: string) => Effect.Effect<void>
  readonly dropWaits: (chatId: string) => Effect.Effect<void>
  readonly waitTail: Waits["waitTail"]
  readonly retry: (chatId: string, messageId: string) => Effect.Effect<void, ChatNotFound>
  // The chat's Run: the person starts the project's server (as zorel_preview does, with no approval: it's theirs).
  readonly preview: (chatId: string, input: { script?: string | undefined; command?: string | undefined; folder?: string | undefined }) => Effect.Effect<{ url: string } | { error: string }, ChatNotFound>
  // Pause everything: running turns stop, new ones wait queued, routines don't fire.
  // "Edit from here": the chat's engine sessions close, so the next turn starts from what the chat keeps.
  readonly forget: (chatId: string) => Effect.Effect<void>
  // Tells the chat its memories changed: kept on their own or proposed for review (the "remembered" event).
  readonly remembered: (chatId: string, saved: ReadonlyArray<Memory>) => Effect.Effect<void>
  // The time set for a chat to continue came (spec 059). True: the watcher saw to it. False: send its continuation.
  readonly goOn: (chatId: string, at: number) => Effect.Effect<boolean>
  readonly paused: () => boolean
  readonly setPaused: (paused: boolean) => Effect.Effect<void>
  readonly setMaxRunning: (max: number) => Effect.Effect<void>
  readonly setMaxPerChat: (max: number) => Effect.Effect<void>
  readonly decide: (approvalId: string, outcome: Exclude<ApprovalOutcome, "expired">, reason?: string, overrides?: ReadonlyArray<AgentOverride>, actionHash?: string, personId?: string) => Effect.Effect<void, ApprovalNotFound | AdminsOnly>
  // Spec 013: a routine flow's step waits for the person (a write, an "Ask me"), with no turn behind it. The card goes
  // to the routine's chat and Needs you like any other; "Always allow" saves the rule on the agent.
  readonly requestApproval: (req: RunStepApproval) => Effect.Effect<{ readonly outcome: ApprovalOutcome; readonly reason: string | null }>
  readonly subscribeChat: (chatId: string) => Stream.Stream<ChatEvent, ChatNotFound>
  readonly subscribeStatus: Stream.Stream<ChatStatus>
  // Every turn that ended, in any chat (spec 012: routine runs read their outcome from it).
  readonly finished: Stream.Stream<FinishedTurn>
  readonly busy: (chatId: string) => boolean // a turn is running in the chat now
  readonly agentBusy: (chatId: string, agentId: string) => boolean // that agent's turn is running in the chat now
  // A task's copies into the project folder now (spec 060); what it answers says what came of it.
  readonly joinPart: (chatId: string) => Effect.Effect<PartJoined>
  // A chat was deleted (spec 011): its engine sessions close, its open event streams end, and what the server kept
  // live for it goes.
  readonly release: (chatId: string) => Effect.Effect<void>
  // A task by hand (spec 030): the hand-off path with the person as its author and nobody waiting on the answer. A new
  // task row, or `taskId`'s planned one (false: it had started meanwhile). Answers the task's id.
  readonly startOwnTask: (input: { readonly origin: Chat; readonly target: Agent; readonly title: string; readonly text: string; readonly personId: string; readonly taskId?: string }) => Effect.Effect<string>
  // Engine sessions kept open between turns (Claude Code, Codex: a process each), and closing one to free it; the
  // chat's next turn opens a new one from the resume point.
  readonly liveSessions: () => ReadonlyArray<{ key: string; chatId: string; agentId: string | null; provider: string; usedAt: number; pid: number | undefined }>
  readonly closeSession: (key: string) => Effect.Effect<void>
}

export interface RunStepApproval {
  readonly chatId: string
  readonly runStepId: string
  readonly agentId: string | null
  readonly kind: "tool" | "question"
  readonly tool: string
  readonly summary: string
  readonly args: string // the card's text, masked
  readonly params?: unknown // the raw params the step will run (spec 047), hashed into the card
  readonly alwaysKey: string | null
  readonly expiresMs?: number | undefined
  readonly about?: ApprovalAbout | undefined // the connector a step calls, for the card's plain words
  // Told once the card exists (spec 013: an "Ask me" also goes to Telegram, with its id to answer by).
  readonly notify?: ((approval: Approval) => Effect.Effect<void>) | undefined
}
