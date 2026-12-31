// Approval cards: one waits for the person's decision (an approval, or a question's answer); expiry counts as denial.
import type { Agent, Chat } from "@zorel/contracts"
import { type AgentOverride, ApprovalNotFound, type Approval, type ApprovalOutcome, type WorkStep } from "@zorel/contracts/events"
import { Deferred, Duration, Effect } from "effect"
import { describe } from "./approval-words"
import { mayGiveFull } from "#server/access/access"
import { Actions } from "#server/access/audit"
import { listsChanged } from "#server/lib/changes"
import type { TurnRow } from "../db"
import { APPROVAL_MS, type NativeApproval } from "../engines/session"
import { permissionsOf, withAlways } from "#server/access/permissions"
import type { RuntimeCore } from "./core"
import { ACTION_CHANGED, actionHash } from "./action-hash"
import { type Decision, ev, QUESTION_LABEL } from "./policy"
import { effectiveAccess } from "#server/agents/team"
import { PREVIEW_TOOL } from "#server/workspace/preview"
import type { RunStepApproval } from "./types"

// How long a card in a task may wait before the agent that handed the task out goes on without it (spec 058). Mutable so
// tests need not wait.
export const HELD = { ms: 5 * 60_000 }

export const makeApprovals = (rt: RuntimeCore) => {
  const { store, audit, nameOf } = rt
  // approval id → its waiter: the decision comes with the person's words (a question's answer, what to change in a
  // proposal) and, on an agent proposal, what they set before approving.
  const waiting = new Map<string, Deferred.Deferred<Decision>>()
  const told = new WeakSet<TurnRow>() // turns whose wait was already passed on: once each, however many cards
  // One approval card (MCP tool or native call): persisted, published, waited on; expiry counts as denial.
  // alwaysKey: the rule "Always allow" would save on the agent (null: this call can only be allowed once).
  const askApproval = (chat: Chat, row: TurnRow, agent: Agent | undefined, s: WorkStep | undefined, req: NativeApproval, alwaysKey: string | null = null) =>
    Effect.map(waitFor(chat, row, agent, s, req, alwaysKey), (r) => r.outcome)
  // The card itself (an approval, or a question when `waits` is "answer"): its id and how it ended.
  // Spec 047: a yes applies only to the action it was drawn from. `params` is read again once the person decided (the
  // handler's own object: a change made meanwhile shows); on a mismatch the yes becomes a denial with a visible reason.
  const bound = (id: string, chatId: string, agentId: string | null, tool: string, params: unknown, hash: string | null, d: Decision, scope?: string) =>
    hash === null || (d.outcome !== "approved" && d.outcome !== "always") || actionHash(tool, params, scope) === hash
      ? Effect.succeed(d)
      : store.denyApproved(id, ACTION_CHANGED).pipe(
          Effect.andThen(audit.record(Actions.approvalDenied, { target: { id, name: tool }, after: { tool, chatId, agentId }, reason: "action-changed" })),
          Effect.andThen(rt.publish(chatId, ev("approval-resolved", { approvalId: id, outcome: "denied", reason: ACTION_CHANGED, by: "rule" }))),
          Effect.as<Decision>({ outcome: "denied", reason: ACTION_CHANGED, overrides: [] })
        )
  const waitFor = (chat: Chat, row: TurnRow, agent: Agent | undefined, s: WorkStep | undefined, req: NativeApproval, alwaysKey: string | null, waits: "ok" | "answer" = "ok") =>
    Effect.gen(function* () {
      const now = Date.now()
      const hash = req.kind === "question" || req.params === undefined ? null : actionHash(req.tool, req.params, req.scope)
      const { words, preview, summary, args } = yield* describe(req) // summary and args masked
      const approval = yield* store.addApproval({
        chatId: chat.id, turnId: row.id, stepId: s?.id ?? null, agentId: agent?.id ?? null, kind: req.kind, tool: req.tool,
        summary, args, cwd: req.cwd, alwaysKey: agent ? alwaysKey : null, proposal: req.proposal ?? null, expiresAt: now + APPROVAL_MS,
        words, preview, actionHash: hash
      })
      const d = yield* Deferred.make<Decision>()
      waiting.set(approval.id, d)
      if (s) yield* rt.publish(chat.id, ev("step-finished", { step: { ...s, status: "waiting" } }))
      yield* rt.announce(approval)
      yield* rt.setStatus(chat.id, "waiting", agent?.id ?? null, waits === "answer" ? QUESTION_LABEL : `${nameOf(agent)} waits for your OK`)
      const soon = yield* Effect.timeoutOption(Deferred.await(d), Duration.millis(HELD.ms))
      if (soon._tag === "None" && !told.has(row)) {
        told.add(row)
        yield* rt.heldUp(chat.id).pipe(Effect.catchCause((c) => Effect.logWarning("held card not passed on", String(c))))
      }
      const decision = yield* Deferred.await(d).pipe(
        Effect.timeoutOption(Duration.millis(APPROVAL_MS - HELD.ms)),
        Effect.flatMap((o) => (o._tag === "Some" ? Effect.succeed(o.value) : expire(chat.id, approval.id))),
        Effect.ensuring(Effect.sync(() => waiting.delete(approval.id)))
      )
      yield* rt.backToWork(chat.id, agent?.id ?? null, `${nameOf(agent)} is working`)
      return yield* bound(approval.id, chat.id, agent?.id ?? null, req.tool, req.params, hash, decision, req.scope)
    })

  const expire = (chatId: string, id: string) =>
    store.resolveApproval(id, "expired", null, "expiry").pipe(
      Effect.tap((a) => (a ? rt.publish(chatId, ev("approval-resolved", { approvalId: id, outcome: "expired", reason: null, by: "expiry" })) : Effect.void)),
      Effect.as<Decision>({ outcome: "expired", reason: null, overrides: [] }),
      // Closed by its turn's end: the one waiting on it (a question tool, an approver) lets go now, not in 30 minutes.
      Effect.tap((d) => { const w = waiting.get(id); return w ? Deferred.succeed(w, d) : Effect.void })
    )

  // actionHash: the one the card was drawn from; a different one (a stale card) is refused and changes nothing.
  // Whether a yes to this card reaches the whole machine, which only an owner or admin may allow: it runs a command in a
  // shell outside the sandbox (a preview), or gives an agent full access: it asks for it, or the proposed agent (with what the person
  // set on the card) has it.
  const givesFull = (a: Approval, overrides: ReadonlyArray<AgentOverride> = []) =>
    a.tool === PREVIEW_TOOL.name ||
    a.title?.key === "approval.titles.accessFull" ||
    (a.proposal?.kind === "create" && a.proposal.agents.some((p, i) => effectiveAccess({ access: overrides[i]?.access ?? p.access, permissions: overrides[i]?.permissions ?? p.permissions }) === "full"))

  const decide = (approvalId: string, outcome: Exclude<ApprovalOutcome, "expired">, reason?: string, overrides?: ReadonlyArray<AgentOverride>, actionHash?: string, personId?: string) =>
    Effect.gen(function* () {
      const open = (yield* store.openApprovals()).find((x) => x.id === approvalId)
      if (open && outcome !== "denied") yield* mayGiveFull(givesFull(open, overrides))
      // A no with words is a change the person asks for: the agent hears them as their message, whatever tool or engine asked. A question's
      // answer and a proposal's changes go with the decision instead, and a routine's step has no turn to hear them.
      const change = outcome === "denied" && open?.turnId && open.kind !== "question" && !open.proposal ? reason?.trim() : undefined
      const a = yield* store.resolveApproval(approvalId, outcome, change ? null : (reason ?? null), "user", actionHash)
      if (!a) return yield* new ApprovalNotFound({ approvalId })
      yield* audit.record(outcome === "denied" ? Actions.approvalDenied : Actions.approvalApproved, {
        target: { id: a.id, name: a.summary },
        after: { tool: a.tool, chatId: a.chatId, agentId: a.agentId },
        ...(reason && { reason })
      })
      // "Always allow": the rule goes on the agent (its Tools tab lists it, with a way to take it back).
      if (outcome === "always" && a.alwaysKey && a.agentId) {
        const target = yield* store.agent(a.agentId)
        if (target) yield* Effect.andThen(store.updateAgent(target.id, { permissions: withAlways(permissionsOf(target), a.alwaysKey) }), listsChanged("agents"))
      }
      const d = waiting.get(approvalId)
      if (d) yield* Deferred.succeed(d, { outcome, reason: reason?.trim() || null, overrides: overrides ?? [] })
      yield* rt.publish(a.chatId, ev("approval-resolved", { approvalId, outcome, reason: change ? null : (reason ?? null), by: "user" }))
      if (change) yield* hear(a, change, personId)
    })

  /** The person's words to the agent that asked: into its reply when the engine takes them, else as its next turn. */
  const hear = (a: Approval, text: string, personId?: string) =>
    Effect.gen(function* () {
      const chat = yield* store.chat(a.chatId)
      const who = a.agentId ? yield* store.agent(a.agentId) : undefined
      if (!chat) return
      const joined = yield* rt.steering.get(rt.steerKey(chat.id, a.agentId))?.steer(text) ?? Effect.succeed(false)
      const messageId = yield* rt.addUserMessage(chat.id, text, undefined, false, personId ?? null)
      yield* rt.enqueueRecipients(chat, { lead: who, targets: [who], calls: [] }, null, joined ? [a.agentId] : [], false, undefined, undefined, messageId)
    })

  const requestApproval = (req: RunStepApproval) =>
    Effect.gen(function* () {
      const wait = req.expiresMs ?? APPROVAL_MS
      const hash = req.kind === "question" || req.params === undefined ? null : actionHash(req.tool, req.params)
      const { words, preview, summary, args } = yield* describe(req) // summary and args masked
      const approval = yield* store.addApproval({
        chatId: req.chatId, turnId: null, runStepId: req.runStepId, stepId: null, agentId: req.agentId, kind: req.kind, tool: req.tool,
        summary, args, cwd: null, alwaysKey: req.agentId ? req.alwaysKey : null, expiresAt: Date.now() + wait,
        words, preview, actionHash: hash
      })
      const d = yield* Deferred.make<Decision>()
      waiting.set(approval.id, d)
      yield* rt.announce(approval)
      if (req.notify) yield* req.notify(approval).pipe(Effect.catchCause((c) => Effect.logWarning("approval notice failed", String(c))))
      // The person's words with the decision ("Edit the text first" on an Ask me) come with it.
      const decided = yield* Deferred.await(d).pipe(
        Effect.timeoutOption(Duration.millis(wait)),
        Effect.flatMap((o) => (o._tag === "Some" ? Effect.succeed(o.value) : expire(req.chatId, approval.id))),
        Effect.ensuring(Effect.sync(() => waiting.delete(approval.id)))
      )
      const { outcome, reason } = yield* bound(approval.id, req.chatId, req.agentId, req.tool, req.params, hash, decided)
      return { outcome, reason }
    })

  return { askApproval, waitFor, expire, decide, requestApproval }
}
export type Approvals = ReturnType<typeof makeApprovals>
