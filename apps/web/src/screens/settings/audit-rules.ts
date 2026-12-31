// The audit log's rules (GPUI audit.rs): which actions have a sentence, how entries group by day, how a span of days
// becomes the query's bounds, and what each entry looks like.
import { formatDate, t, type MessageKey } from "@zorel/i18n"
import type { AuditEntry } from "./types"

export type AuditKind = "all" | "providers" | "projects" | "tools" | "approvals"
export const KINDS: readonly AuditKind[] = ["all", "providers", "projects", "tools", "approvals"]
export const DAY_MS = 86_400_000

/** The actions with a sentence in the catalog; any other shows as recorded. */
const ACTIONS = new Set([
  "project.created", "project.updated", "project.deleted", "agent.created", "agent.updated", "agent.deleted",
  "team.created", "team.updated", "team.deleted", "routine.history_cleared", "account.added", "account.renamed",
  "account.removed", "account.signin_started", "api_key.set", "api_key.cleared", "mcp_server.added", "mcp_server.updated",
  "mcp_server.removed", "failover_terms.accepted", "approval.approved", "approval.denied", "turn.undone", "storage.cleaned",
  "chat.access_changed", "desktop.installed", "cli.installed", "server.update_asked", "computer.erased", "git.committed", "git.pushed",
  "git.branched", "git.pr_created", "git.merged", "git.discarded", "ssh.ran", "ssh.trusted",
  "vault.created", "vault.changed", "vault.deleted", "vault.used", "vault.refused", "vault.signed_out",
  "program.created", "program.revoked", "whatsapp.linked", "whatsapp.unlinked", "whatsapp.given", "whatsapp.taken", "whatsapp.sent", "auth.signed_in", "web.signed_out", "web.sign_in_failed", "web.locked", "web.password_reset", "device.created", "device.paired", "device.renamed", "device.revoked", "device.approved", "device.code_made", "team.joined", "team.renamed", "team.invited", "team.invite_cancelled", "team.role_changed", "team.member_removed", "team.project_member_added", "team.project_member_removed"
])
const FIELDS = new Set(["name", "brief", "path", "instructions", "model", "accountId", "effort", "failover", "access", "label", "mode", "enabled", "provider"])

/** The sentence of an entry ("Created the agent Duda"), or the action as recorded when the catalog has none. */
export function sentence(entry: Pick<AuditEntry, "action" | "target">): string {
  if (!ACTIONS.has(entry.action)) return entry.action
  return t(`audit.actions.${entry.action.replace(".", "_")}` as MessageKey, { name: entry.target.name })
}

export const fieldName = (field: string): string => (FIELDS.has(field) ? t(`audit.fields.${field}` as MessageKey) : field)

/** A value in the before/after lines: "—" for none. */
export const shown = (value: string | null): string => (value === null || value === "" ? "—" : value)

/** The start of a calendar day on this computer (a "YYYY-MM-DD" day), in epoch ms. */
export const dayStart = (day: string): number => {
  const [y, m, d] = day.split("-").map(Number)
  return new Date(y!, m! - 1, d).getTime()
}

/** The query's bounds for a span of days (first and last, both included): from the start of the first to the end of the last. Both open for any day. */
export function span(days: { first: string; last: string } | null): { from?: number; to?: number } {
  if (!days) return {}
  const next = new Date(dayStart(days.last))
  next.setDate(next.getDate() + 1) // not +24h: a day with a clock change is not 24 hours
  return { from: dayStart(days.first), to: next.getTime() }
}

/** The day a group is titled with: Today, Yesterday, or the date. */
export function dayTitle(at: number, now: number): string {
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  if (at >= today.getTime()) return t("audit.today")
  if (at >= yesterday.getTime()) return t("audit.yesterday")
  return formatDate(at)
}

/** Entries (newest first) in runs of the same day, each run titled. */
export function groupByDay<E extends { at: number }>(entries: readonly E[], now: number): Array<{ day: string; entries: E[] }> {
  const groups: Array<{ day: string; entries: E[] }> = []
  for (const entry of entries) {
    const day = dayTitle(entry.at, now)
    const last = groups.at(-1)
    if (last?.day === day) last.entries.push(entry)
    else groups.push({ day, entries: [entry] })
  }
  return groups
}

type AuditTone = "danger" | "success" | "neutral"
export type AuditGlyph = "agent" | "team" | "project" | "connector" | "undo" | "approval" | "key"

/** The icon of what was touched, and the tone of what happened to it (never colour alone: the outcome has its own mark and word). */
export function look(entry: Pick<AuditEntry, "action" | "outcome">): { glyph: AuditGlyph; tone: AuditTone } {
  const [resource, verb = ""] = entry.action.split(".")
  const glyph: AuditGlyph = ({ agent: "agent", team: "team", project: "project", mcp_server: "connector", turn: "undo", approval: "approval" } as const)[resource as "agent"] ?? "key"
  const failed = entry.outcome !== "success"
  const tone: AuditTone = failed || ["deleted", "removed", "denied", "cleared"].includes(verb) ? "danger" : ["created", "added", "approved", "set"].includes(verb) ? "success" : "neutral"
  return { glyph, tone }
}

/** The page counts: "1–50 of 120", and how many pages. */
export function pager(total: number, pageSize: number, page: number, shown: number) {
  const size = Math.max(1, pageSize)
  return { pages: Math.max(1, Math.ceil(total / size)), first: page * size + 1, last: page * size + shown }
}
