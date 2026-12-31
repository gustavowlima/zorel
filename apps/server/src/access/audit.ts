// Audit log (Settings › Audit log): who changed what in Zorel, with the fields before → after. Built on evlog's
// audit helpers: the action vocabulary (defineAuditAction), the event shape and idempotency key (audit) and the
// redacted diff (auditDiff). The event is written straight to SQLite inside the Effect that made the change, so
// a change and its record share one process and tests stay isolated (no global drain). Secrets never enter:
// API keys and MCP env values are recorded by name only, and *key/*token/*secret paths are redacted anyway.
import { AUDIT_PAGE, type AuditEntry, type AuditKind, type AuditPage } from "@zorel/contracts"
import { Context, Effect, Layer } from "effect"
import { type AuditActor, audit, auditDiff, defineAuditAction, initLogger } from "evlog"
import { LOCAL_ACTOR } from "./access"
import { Store } from "#server/db"

const action = <A extends string>(name: A, target: string) => defineAuditAction(name, { target })
export const Actions = {
  projectCreated: action("project.created", "project"),
  projectUpdated: action("project.updated", "project"),
  projectDeleted: action("project.deleted", "project"),
  agentCreated: action("agent.created", "agent"),
  agentUpdated: action("agent.updated", "agent"),
  agentDeleted: action("agent.deleted", "agent"),
  teamCreated: action("team.created", "agent"),
  teamUpdated: action("team.updated", "agent"),
  teamDeleted: action("team.deleted", "agent"),
  routineHistoryCleared: action("routine.history_cleared", "agent"),
  chatAccessChanged: action("chat.access_changed", "chat"),
  accountAdded: action("account.added", "account"),
  accountRenamed: action("account.renamed", "account"),
  accountRemoved: action("account.removed", "account"),
  accountSignInStarted: action("account.signin_started", "account"),
  apiKeySet: action("api_key.set", "api_key"),
  apiKeyCleared: action("api_key.cleared", "api_key"),
  desktopInstalled: action("desktop.installed", "tool"),
  cliInstalled: action("cli.installed", "tool"),
  serverUpdateAsked: action("server.update_asked", "tool"),
  computerErased: action("computer.erased", "agent"),
  browserControlTaken: action("browser.control_taken", "chat"),
  browserControlReturned: action("browser.control_returned", "chat"),
  reviewVerdict: action("review.verdict", "agent"), // a reviewer agent's verdict on another agent's work, as the server read it
  mcpAdded: action("mcp_server.added", "mcp_server"),
  mcpUpdated: action("mcp_server.updated", "mcp_server"),
  mcpRemoved: action("mcp_server.removed", "mcp_server"),
  mcpUsed: action("mcp_server.used", "mcp_server"), // a call that may change something went through the person's connection (who, which agent, which tool)
  vaultCreated: action("vault.created", "login"),
  vaultChanged: action("vault.changed", "login"),
  vaultDeleted: action("vault.deleted", "login"),
  vaultUsed: action("vault.used", "login"), // an agent signed in with it
  vaultRefused: action("vault.refused", "login"),
  vaultSignedOut: action("vault.signed_out", "login"),
  programCreated: action("program.created", "program"), // a token for a program outside Zorel (spec 064); never the token
  programRevoked: action("program.revoked", "program"),
  whatsappLinked: action("whatsapp.linked", "whatsapp"), // the target is the number's name (spec 065); never a phone, a contact or a message
  whatsappUnlinked: action("whatsapp.unlinked", "whatsapp"),
  whatsappGiven: action("whatsapp.given", "whatsapp"), // which agent answers one of its conversations, and whether alone
  whatsappTaken: action("whatsapp.taken", "whatsapp"),
  whatsappSent: action("whatsapp.sent", "whatsapp"), // an agent wrote to someone
  meetingStarted: action("meeting.started", "meeting"), // the target is the meeting's id; never its link or what was said
  meetingLeft: action("meeting.left", "meeting"),
  meetingFailed: action("meeting.failed", "meeting"),
  failoverTermsAccepted: action("failover_terms.accepted", "preference"),
  approvalApproved: action("approval.approved", "approval"),
  approvalDenied: action("approval.denied", "approval"),
  turnUndone: action("turn.undone", "turn"),
  storageCleaned: action("storage.cleaned", "storage"),
  gitCommitted: action("git.committed", "project"),
  gitPushed: action("git.pushed", "project"),
  gitBranched: action("git.branched", "project"),
  gitPrCreated: action("git.pr_created", "project"),
  gitMerged: action("git.merged", "project"), // an agent's own worktree merged into the chat's folder (spec 016)
  gitDiscarded: action("git.discarded", "project"),
  sshRan: action("ssh.ran", "host"), // a command the person approved, run on another computer (spec 017)
  sshTrusted: action("ssh.trusted", "host"), // a host key the person compared and pinned
  workspaceCopied: action("workspace.copied", "workspace") // spec 023: items imported from another workspace (counts only)
} as const
type Action = (typeof Actions)[keyof typeof Actions]

const REDACT = ["**.key", "**.token", "**.secret", "**.password", "**.env"]
// Phase 8 seam: the hosted mode passes the request's Actor; locally it is always the owner.
const owner: AuditActor = { type: "user", id: LOCAL_ACTOR.id }

interface AuditInput {
  readonly target: { readonly id: string; readonly name: string }
  readonly before?: Record<string, unknown> | undefined // only the fields that changed are kept
  readonly after?: Record<string, unknown> | undefined
  readonly outcome?: "success" | "failure" | "denied"
  readonly reason?: string | null
  readonly actor?: AuditActor
}

interface AuditService {
  readonly record: (action: Action, input: AuditInput) => Effect.Effect<void>
  readonly list: (q: AuditFilter) => Effect.Effect<AuditPage>
}

interface AuditFilter {
  readonly kind?: AuditKind | undefined
  readonly q?: string | undefined
  readonly from?: number | undefined
  readonly to?: number | undefined
  readonly page?: number | undefined
}

// A kind of change, as the action prefixes it covers.
const KIND_PREFIXES: Record<Exclude<AuditKind, "all">, ReadonlyArray<string>> = {
  providers: ["account", "api_key", "failover_terms"],
  projects: ["project", "agent", "chat", "git"],
  tools: ["mcp_server", "vault", "program", "whatsapp"],
  approvals: ["approval", "turn", "review"]
}

const show = (v: unknown) => (v === undefined || v === null ? null : typeof v === "string" ? v : JSON.stringify(v))
const pointer = (path: string) => path.replace(/^\//, "").split("/")[0]!

export class Audit extends Context.Service<Audit, AuditService>()("Audit") {
  static layer = Layer.effect(
    Audit,
    Effect.gen(function* () {
      const store = yield* Store
      // evlog would print each event to stdout; the store is the only sink.
      initLogger({ silent: true, drain: () => undefined })
      return {
        record: (a, input) =>
          Effect.gen(function* () {
            const diff = input.before || input.after ? auditDiff(input.before ?? {}, input.after ?? {}, { redactPaths: REDACT, includeBefore: true }) : undefined
            const event = audit(
              a({
                actor: input.actor ?? owner,
                target: { id: input.target.id, name: input.target.name },
                outcome: input.outcome ?? "success",
                ...(input.reason && { reason: input.reason }),
                ...(diff && { changes: diff })
              })
            )
            const fields = event?.audit
            if (!fields) return
            // One row per changed top-level field: before (redacted snapshot) → after (patch value).
            const before = (diff?.before ?? {}) as Record<string, unknown>
            const changes = [...new Set((diff?.patch ?? []).map((op) => pointer(op.path)))].map((field) => ({
              field,
              before: show(before[field]),
              after: show(diff?.patch.find((op) => pointer(op.path) === field && op.op !== "remove") ? (input.after ?? {})[field] : undefined)
            }))
            yield* store.addAudit({
              // Not evlog's idempotency key: it is the same for two equal changes in the same instant
              // (change a model and change it back), and each one must be kept. Written once, no retries.
              id: crypto.randomUUID(),
              at: Date.parse(String(event.timestamp)) || Date.now(),
              action: fields.action,
              actorType: fields.actor.type,
              actorId: fields.actor.id,
              targetType: fields.target?.type ?? "unknown",
              targetId: fields.target?.id ?? "",
              targetName: input.target.name,
              outcome: fields.outcome,
              reason: fields.reason ?? null,
              changes: changes.map((c) => (REDACT.some((p) => p.endsWith(`.${c.field}`)) ? { ...c, before: c.before && "[REDACTED]", after: c.after && "[REDACTED]" } : c))
            })
          }).pipe(Effect.catchCause((cause) => Effect.logWarning("audit event not recorded", { cause: String(cause) }))), // never breaks the change itself
        list: (f) => {
          const page = Math.max(0, Math.floor(f.page ?? 0))
          return Effect.map(
            store.auditLog({
              prefixes: f.kind && f.kind !== "all" ? KIND_PREFIXES[f.kind] : undefined,
              q: f.q?.trim() || undefined,
              from: f.from,
              to: f.to,
              limit: AUDIT_PAGE,
              offset: page * AUDIT_PAGE
            }),
            ({ rows, total }) => ({
              total,
              page,
              pageSize: AUDIT_PAGE,
              entries: rows.map((r): AuditEntry => ({
            id: r.id,
            at: r.at,
            action: r.action,
            actor: { type: r.actorType, id: r.actorId },
            target: { type: r.targetType, id: r.targetId, name: r.targetName },
            outcome: r.outcome,
            reason: r.reason,
            changes: r.changes
              }))
            })
          )
        }
      }
    })
  )
}

// The fields of `after` that differ from `before`, with their old values: what an update changed.
export function changed<T extends object>(before: T, after: T, keys: ReadonlyArray<string>) {
  const b: Record<string, unknown> = {}
  const a: Record<string, unknown> = {}
  for (const k of keys) {
    const x = (before as Record<string, unknown>)[k]
    const y = (after as Record<string, unknown>)[k]
    if (JSON.stringify(x) !== JSON.stringify(y)) {
      b[k] = x
      a[k] = y
    }
  }
  return { before: b, after: a }
}
