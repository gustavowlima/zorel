// The engine's settings endpoints (spec 036 phase 2): preferences, accounts and keys, the agent CLIs, the agent's own
// computer and computer apps, storage, the audit log and suggestions. Part B of Settings (phone, skills, connectors,
// ...) keeps its calls in settingsB.ts.
import {
  AuditPage,
  CliState,
  DesktopStatus,
  InstalledApp,
  KeyInfo,
  ModelInfo,
  Preferences,
  ProviderAccount,
  ServerVersion,
  type UpdateWhen,
  StorageReport,
  SuggestionsSetting
} from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client"

// The contract keeps these private to the group that uses them: same shapes here, decoded the same way.
const LoginStarted = Schema.Struct({ url: Schema.NullOr(Schema.String), output: Schema.optional(Schema.String) })
const ComputerStatus = Schema.Struct({ engine: Schema.NullOr(Schema.Literals(["podman", "docker"])), problem: Schema.NullOr(Schema.String) })
const ComputerState = Schema.Struct({
  state: Schema.Literals(["off", "pulling", "starting", "running", "stopped", "unavailable"]),
  problem: Schema.NullOr(Schema.String)
})
// GET /api/workspace/import: whether an import waits for the next start (and what it holds, once staged).
const ImportState = Schema.Struct({ pending: Schema.Boolean, projects: Schema.optional(Schema.Number), chats: Schema.optional(Schema.Number) })
// The answers of routes that return nothing.
const Nothing = Schema.Unknown

export type AuditKind = "all" | "providers" | "projects" | "tools" | "approvals"
interface AuditFilter {
  kind?: AuditKind
  q?: string
  /** Epoch ms: first instant included. */
  from?: number
  /** Epoch ms: first instant excluded. */
  to?: number
  page?: number
}

/** The query string of an audit request: only what narrows the log ("all" and a blank search narrow nothing). */
export function auditQuery(filter: AuditFilter): string {
  const parts: string[] = []
  if (filter.kind && filter.kind !== "all") parts.push(`kind=${filter.kind}`)
  const words = filter.q?.trim()
  if (words) parts.push(`q=${encodeURIComponent(words)}`)
  if (filter.from !== undefined) parts.push(`from=${filter.from}`)
  if (filter.to !== undefined) parts.push(`to=${filter.to}`)
  if (filter.page) parts.push(`page=${filter.page}`)
  return parts.length ? `?${parts.join("&")}` : ""
}

export type CliId = "claude" | "codex" | "antigravity" | "opencode"
type StorageCleanup = "backups" | "orphans"
type AccountProviderId = "claude" | "codex" | "antigravity"
interface TimeProfileInput {
  timeZone: string
  quietHours: { from: string; to: string } | null
  dayStartSet: number | null
}

export const settingsApi = (client: Client) => ({
  preferences: () => client.get("/api/preferences", Preferences),
  setMaxRunning: (value: number) => client.put("/api/preferences/max-running", { value }, Preferences),
  setMaxOpenTasks: (value: number) => client.put("/api/preferences/max-open-tasks", { value }, Preferences),
  setMaxPerChat: (value: number) => client.put("/api/preferences/max-per-chat", { value }, Preferences),
  /** Automatic turns per agent per hour; 0 = no limit. */
  setMaxAutomatic: (value: number) => client.put("/api/preferences/max-automatic", { value }, Preferences),
  /** Input tokens past which a chat's session starts over from its summary. */
  setSessionMaxContext: (value: number) => client.put("/api/preferences/session-max-context", { value }, Preferences),
  /** "" goes back to the automatic memory model. */
  setMemoryModel: (model: string) => client.put("/api/preferences/memory-model", { model }, Preferences),
  setTimeProfile: (profile: TimeProfileInput) => client.put("/api/preferences/time", profile, Preferences),
  models: () => client.get("/api/models", Schema.Array(ModelInfo)),

  accounts: () => client.get("/api/accounts", Schema.Array(ProviderAccount)),
  addAccount: (provider: AccountProviderId, label: string) => client.post("/api/accounts", { provider, label }, ProviderAccount),
  removeAccount: (id: string) => client.remove(`/api/accounts/${encodeURIComponent(id)}`),
  /** Starts the sign-in: the page to open and, on a server, what the CLI printed. */
  signIn: (id: string) => client.post(`/api/accounts/${encodeURIComponent(id)}/login`, {}, LoginStarted),
  sendLoginCode: (id: string, code: string) => client.post(`/api/accounts/${encodeURIComponent(id)}/login/code`, { code }, Nothing),

  keys: () => client.get("/api/keys", Schema.Array(KeyInfo)),
  /** An empty value deletes the key. The engine keeps it in the system keychain. */
  setKey: (name: string, value: string) => client.put(`/api/keys/${encodeURIComponent(name)}`, { value }, Nothing),

  /** A hosted server's version and the latest one (admins only: a member is refused). */
  serverVersion: () => client.get("/api/version", ServerVersion),
  /** Asks the server to update itself; `update` in the answers then says how it goes. */
  updateServer: (when: UpdateWhen = "now") => client.post(`/api/version/update?when=${when}`, {}, ServerVersion),
  clis: (fresh = false) => client.get(`/api/cli${fresh ? "?fresh=1" : ""}`, Schema.Array(CliState)),
  /** The installs under way by CLI: how much arrived, 0 to 1 (1: being checked and put in place). */
  cliInstalling: () => client.get("/api/cli/installing", Schema.Record(Schema.String, Schema.Number)),
  installCli: (id: CliId) => client.post(`/api/cli/${id}/install`, {}, Nothing),

  audit: (filter: AuditFilter = {}) => client.get(`/api/audit${auditQuery(filter)}`, AuditPage),

  storage: () => client.get("/api/storage", StorageReport),
  cleanStorage: (id: StorageCleanup) => client.post(`/api/storage/clean/${id}`, {}, StorageReport),
  importState: () => client.get("/api/workspace/import", ImportState),
  cancelImport: () => client.remove("/api/workspace/import"),

  computer: () => client.get("/api/computer", ComputerStatus),
  computerState: (agentId: string) => client.get(`/api/computer/${encodeURIComponent(agentId)}/state`, ComputerState),
  startComputer: (agentId: string) => client.post(`/api/computer/${encodeURIComponent(agentId)}/start`, {}, ComputerState),
  restartComputer: (agentId: string) => client.post(`/api/computer/${encodeURIComponent(agentId)}/restart`, {}, ComputerState),
  openComputerFolder: (agentId: string) => client.post(`/api/computer/${encodeURIComponent(agentId)}/open`, {}, Nothing),
  eraseComputer: (agentId: string) => client.post(`/api/computer/erase/${encodeURIComponent(agentId)}`, {}, Nothing),

  desktop: () => client.get("/api/desktop", DesktopStatus),
  installDesktop: () => client.post("/api/desktop/install", {}, DesktopStatus),
  openDesktopGuide: () => client.post("/api/desktop/guide", {}, Nothing),
  runningApps: () => client.get("/api/desktop/running", Schema.Array(Schema.String)),
  installedApps: () => client.get("/api/desktop/apps", Schema.Array(InstalledApp)),

  suggestions: () => client.get("/api/suggestions/setting", SuggestionsSetting),
  setSuggestions: (enabled: boolean) => client.put("/api/suggestions/setting", { enabled }, SuggestionsSetting)
})
