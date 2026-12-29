// A live engine session (ARCHITECTURE §6): kept across turns of the same (chat, agent).
// The runtime owns the lifecycle: opens it on the first turn, sends only what the session has not
// seen yet (watermark), and closes it when the stable context, the provider or the account changes.
import { Data, Effect, type Stream } from "effect"
import type { Effort } from "@zorel/contracts"
import { reasonOf } from "#server/lib/command"
import type { ProposalOf } from "@zorel/contracts/events"
import type { EngineEvent, TurnFile, TurnTools } from "#server/engines"
import type { ApprovalAbout } from "#server/runtime/approval-words"

export interface SessionTurnInput {
  readonly model: string // may differ from the open model: the session switches live
  readonly prompt: string // what this turn adds: dynamic context + messages after the watermark
  readonly tools?: TurnTools | undefined
  readonly effort?: Effort | null | undefined // null: the model's default; applied live when it changes
  readonly images?: ReadonlyArray<TurnFile> | undefined // images attached to the new messages
  readonly command?: string | undefined // the new message, when it runs one of the CLI's slash commands
}

// A native tool call that needs the person's OK (ARCHITECTURE §9.2). The runtime shows the approval card
// and gives true (allowed) or false (denied or expired).
export interface NativeApproval {
  readonly kind: "command" | "edit" | "tool" | "network" | "question"
  readonly tool: string
  readonly summary: string
  readonly args: string
  readonly cwd: string | null
  // The raw params that will run (spec 047): hashed with the tool into the card, rechecked once it is approved. Never stored.
  readonly params?: unknown
  readonly scope?: string | undefined // whose connection it runs on (server and person): bound into the hash with the params
  readonly proposal?: ProposalOf | null | undefined // a proposal to create or change agents, as data
  // What the runtime knows beyond the tool's name (a connector, a host), for the card's plain words. Engines leave it out.
  readonly about?: ApprovalAbout | undefined
}
export type Approver = (request: NativeApproval) => Effect.Effect<boolean>
/** Asks the person; a card that couldn't be shown is a no. */
export const asked = (approve: Approver, request: NativeApproval): Effect.Effect<boolean> =>
  Effect.catchCause(approve(request), (cause) => Effect.as(Effect.logWarning("an approval couldn't be asked", cause), false))

export interface EngineSession {
  // Interrupting the stream interrupts the turn; the session stays usable.
  readonly turn: (input: SessionTurnInput) => Stream.Stream<EngineEvent>
  // Adds text to the turn that is running now (real steering). Absent when the engine can't do it:
  // the runtime then queues the message as a normal turn. False if no turn is running.
  readonly steer?: (text: string) => Effect.Effect<boolean>
  readonly alive: () => boolean
  readonly close: Effect.Effect<void>
  // The engine's process (Settings › Processes measures it and what it started), when there is one.
  readonly pid?: () => number | undefined
}

// The app's own server settings. An agent that runs the project's tests or dev server (Zorel's own repo included)
// must not inherit them: ZOREL_MIGRATIONS made a test database use the installed app's older migrations, and
// ZOREL_DB / ZOREL_HOME would point a test at the person's real data.
const APP_ONLY_ENV = ["ZOREL_MIGRATIONS", "ZOREL_PARENT_PID", "ZOREL_DB", "ZOREL_HOME"] as const
export const withoutAppEnv = <T extends Record<string, string | undefined>>(env: T): T => {
  const out = { ...env }
  for (const k of APP_ONLY_ENV) delete out[k]
  return out
}

/** A CLI that couldn't be asked, or gave no answer. */
export class CliFailed extends Data.TaggedError("CliFailed")<{ readonly message: string }> {}
/** Getting ready to start one (its folders): what that throws is its failure. */
export const prepared = (make: () => void) => Effect.try({ try: make, catch: (e) => new CliFailed({ message: reasonOf(e) }) })

// Events of a turn the runtime hasn't taken yet: past it the engine waits (and its CLI with it) instead of piling up.
export const EVENT_BUFFER = 1024

// How long an approval card waits for the person (ARCHITECTURE §9.2); then it counts as a denial. The engines'
// tool-call timeouts for Zorel's gateway must outlast it, or a call dies while the card is still open.
export const APPROVAL_MS = 30 * 60_000
export const GATEWAY_TOOL_TIMEOUT_MS = APPROVAL_MS + 60_000
// How long an interrupted turn gets to stop by itself before its session is closed.
export const INTERRUPT_GRACE_MS = 5_000
