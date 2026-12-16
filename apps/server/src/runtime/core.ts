// The runtime's shared state, made explicit: the services every part uses, the in-memory maps (the database is the
// source; these only hold fibers, waits and live handles) and, in `RuntimeCore`, every part's functions. Each part
// (runtime/*.ts) is made from the core and reads the other parts through it at call time, so they may call one another
// (a turn queues a turn, the worker runs one) without import cycles.
import type { Access, Agent, Chat, Step } from "@zorel/contracts"
import type { SelectionContext } from "@zorel/contracts/artifacts"
import { PASS_TOOL_NAME } from "@zorel/contracts"
import type { ApprovalOutcome, WorkStep } from "@zorel/contracts/events"
import { type Deferred, Effect, type Fiber, type FileSystem } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import { Accounts } from "../accounts.ts"
import { Audit } from "../audit.ts"
import { BrowserService } from "../browser.ts"
import { DataDir } from "../chat.ts"
import { Computers } from "../computer.ts"
import { type Repository, Store, type TurnRow } from "../db.ts"
import { makeDesktopApps } from "../desktop-apps.ts"
import { desktopCli } from "../desktop.ts"
import type { NativeApproval } from "../engines/session.ts"
import { Engines, type TurnTools } from "../engines.ts"
import { Pricing } from "../pricing.ts"
import { Procs } from "../procs.ts"
import { Secrets } from "../secrets.ts"
import { effectiveAccess } from "../team.ts"
import { type GatewayHandle, Tools } from "../tools.ts"
import { Terminals } from "../terminals.ts"
import { Workspace } from "../workspace.ts"
import { Git } from "../git.ts"
import type { ArtifactPorts } from "../turn-tools/context.ts"
import type { Budgets } from "./budget.ts"
import type { Events } from "./events.ts"
import type { Failover } from "./failover.ts"
import type { Previews } from "./previews.ts"
import type { Decision } from "./policy.ts"
import type { Sessions } from "./sessions.ts"
import type { RuntimeService, TurnMark } from "./types.ts"

export const makeBase = Effect.gen(function* () {
  const store = yield* Store
  const dataDir = yield* DataDir
  const { hub, gateway } = yield* Tools
  // Background work that writes later (consolidation, the memory map's backfill and nightly sleep) lives in the
  // runtime's own scope: closing the runtime interrupts it before the database it writes to closes (forkDetach left
  // it running against a closed database once the layer was gone, as in every test that builds the runtime).
  const background = yield* Effect.scope
  // The turns at work, by chat: each one's agent and its fiber (Stop interrupts it).
  const running = new Map<string, Map<string, { agentId: string | null; fiber: Fiber.Fiber<unknown, unknown> }>>()
  return {
    store,
    dataDir,
    hub,
    gateway,
    accounts: yield* Accounts,
    workspace: yield* Workspace,
    git: yield* Git,
    platform: yield* Effect.context<ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>(), // programs and files, for the parts that run them
    pricing: yield* Pricing,
    procs: yield* Procs,
    terminals: yield* Terminals,
    audit: yield* Audit,
    engines: yield* Engines,
    browsers: yield* BrowserService,
    secrets: yield* Secrets,
    services: yield* Effect.context<Store | Engines | DataDir>(),
    desktop: makeDesktopApps(desktopCli(dataDir)), // the computer apps' last numbered lists (spec 008)
    computers: yield* Computers, // agents' own Linux computers (spec 009)
    inBackground: <A, E, R>(work: Effect.Effect<A, E, R>) => Effect.forkIn(work, background),
    // ponytail: in memory per chat, lost on restart (the agent just reads the page again)
    pagesReadBy: new Map<string, Map<string, number>>(),
    artifactPorts: { current: undefined as ArtifactPorts | undefined }, // registered by the live core (live/service.ts) when it starts
    workers: new Map<string, { kicked: boolean; signal: Deferred.Deferred<void> }>(),
    running,
    runsOf: (chatId: string) => running.get(chatId) ?? running.set(chatId, new Map()).get(chatId)!,
    atWork: () => [...running.values()].reduce((n, m) => n + m.size, 0),
    tasked: new Map<string, Set<string>>(), // turn id → teammates it gave a task to (not chained again by mention)
    passedIn: (steps: ReadonlyArray<Step>) => steps.some((s) => s.tool === PASS_TOOL_NAME), // the turn called zorel_pass
    nameOf: (agent: Agent | undefined) => agent?.name ?? "Assistant",
    // The level this turn works at (spec 011): text from outside (a webhook, a watched connector) and what it hands off
    // run at "ask", the narrowest, whatever the agent's or the chat's level. Only ever narrows.
    turnAccess: (agent: Agent | undefined, row: Pick<TurnRow, "outside">): Access => (row.outside ? "ask" : effectiveAccess(agent)),
    run: <A>(e: Effect.Effect<A>) => Effect.runPromise(e)
  }
})
export type RuntimeBase = Effect.Success<typeof makeBase>


// The parts that call one another (a turn queues a turn, the worker runs one), typed here by hand: inferred, their
// types would depend on each other. runtime.ts checks the parts against this (satisfies).
export type QueueEntry = { readonly who: Agent | undefined } & Omit<Parameters<Repository["enqueueTurn"]>[0], "chatId" | "agentId" | "model" | "accountId"> & { readonly model?: string; readonly accountId?: string | null }
export type Recipients = { lead: Agent | undefined; targets: ReadonlyArray<Agent | undefined>; route: boolean; calls: ReadonlyArray<{ first: Agent; teamId: string }> }
export type TurnDone = { text: string; agent: Agent | undefined; team: Agent[]; passed: boolean }
export type OpenTools = (chat: Chat, row: TurnRow, agent: Agent | undefined, keep: (s: Step) => void, onWrite: () => void, fixed?: GatewayHandle, onFinished?: (s: WorkStep) => void, settled?: () => Promise<void>) => Effect.Effect<{ tools: TurnTools | undefined; close: () => void }>
export interface Shared {
  // approvals.ts
  readonly askApproval: (chat: Chat, row: TurnRow, agent: Agent | undefined, s: WorkStep | undefined, req: NativeApproval, alwaysKey?: string | null) => Effect.Effect<ApprovalOutcome>
  readonly waitFor: (chat: Chat, row: TurnRow, agent: Agent | undefined, s: WorkStep | undefined, req: NativeApproval, alwaysKey: string | null, waits?: "ok" | "answer") => Effect.Effect<Decision>
  readonly expire: (chatId: string, id: string) => Effect.Effect<Decision>
  readonly decide: RuntimeService["decide"]
  readonly requestApproval: RuntimeService["requestApproval"]
  // queue.ts
  readonly speaker: Map<string, string>
  readonly queueTurn: (chat: Chat, entry: QueueEntry) => Effect.Effect<TurnRow>
  readonly personOfTurn: (chatId: string, row: Pick<TurnRow, "personId">) => Effect.Effect<string>
  readonly addUserMessage: (chatId: string, text: string, attachmentIds?: ReadonlyArray<string>, outside?: boolean, authorPersonId?: string | null) => Effect.Effect<string> // the message id
  readonly recipientsOf: (chat: Chat, text: string) => Effect.Effect<Recipients>
  readonly enqueueRecipients: (chat: Chat, plan: Recipients, clientId: string | null, joined?: ReadonlyArray<string | null>, outside?: boolean, artifactContext?: SelectionContext, mark?: TurnMark) => Effect.Effect<string | undefined>
  readonly enqueueFor: (chat: Chat, text: string, clientId: string | null, outside?: boolean, artifactContext?: SelectionContext, mark?: TurnMark) => Effect.Effect<string>
  // chain.ts
  readonly teamCalls: (chat: Chat, team: ReadonlyArray<Agent>, text: string, from?: string) => Effect.Effect<Array<{ first: Agent; teamId: string }>>
  readonly chain: (row: TurnRow, done: TurnDone | undefined) => Effect.Effect<void>
  readonly taskChat: (origin: Chat, by: Agent | undefined, target: Agent, label: string, reply: boolean) => Effect.Effect<Chat>
  readonly startTask: (origin: Chat, by: Agent | undefined, target: Agent, task: string, reply: boolean, outside?: boolean) => Effect.Effect<string>
  readonly reportTask: (chatId: string, done: { text: string; agent: Agent | undefined } | undefined) => Effect.Effect<void>
  // run-turn.ts
  readonly runTurn: (row: TurnRow) => Effect.Effect<TurnDone | undefined>
  // worker.ts
  readonly ensureWorker: (chatId: string) => Effect.Effect<void>
  readonly recover: Effect.Effect<void>
  readonly interrupt: RuntimeService["interrupt"]
  readonly setMaxRunning: RuntimeService["setMaxRunning"]
  readonly setMaxPerChat: RuntimeService["setMaxPerChat"]
  readonly setPaused: RuntimeService["setPaused"]
  readonly paused: RuntimeService["paused"]
  // turn-tools/open.ts
  readonly openTools: OpenTools
}

// The token budgets' reservations: one set per runtime (budget.ts), read by the turn runner.
export type RuntimeCore = RuntimeBase & Events & Sessions & Failover & Previews & Shared & { readonly budgets: Budgets }
