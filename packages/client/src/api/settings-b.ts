// The engine's calls for Settings part B (spec 036 phase 2): phone, team, skills, processes, connectors, channels and
// the default backup models. Owned by those screens. Routes that are not in the HttpApi contract (phone, devices, team:
// plain routes of the engine, see apps/server/src/{phone,team}-routes.ts and devices.ts) are decoded here with small
// schemas, tolerant of fields a newer engine adds.
import {
  Chat,
  FileSkill,
  GoogleAccount,
  GoogleClientInfo,
  GoogleConnect,
  McpServer,
  Memory,
  Preferences,
  ProcessList,
  Project,
  ToolInfo,
  UsageSample
} from "@zorel/contracts"
import { ChatStatus } from "@zorel/contracts/events"
import { TeamView } from "@zorel/contracts/routes"
import { Schema } from "effect"
import type { Client } from "../client"

const enc = encodeURIComponent

// ---------- phone and devices ----------

/** One row of GET /api/devices or GET /api/phone/devices. `kind` reads as a computer when absent (servers before it). */
export const DeviceRow = Schema.Struct({
  id: Schema.String,
  personId: Schema.optionalKey(Schema.String),
  name: Schema.String,
  kind: Schema.optionalKey(Schema.String),
  createdAt: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  usedAt: Schema.optionalKey(Schema.NullOr(Schema.Number)),
  model: Schema.optionalKey(Schema.NullOr(Schema.String)),
  os: Schema.optionalKey(Schema.NullOr(Schema.String))
})
export type DeviceRow = typeof DeviceRow.Type
export const DeviceList = Schema.Struct({ devices: Schema.Array(DeviceRow) })
export type DeviceList = typeof DeviceList.Type

/** A code for another device (POST /api/phone/pairing, POST /api/devices/:id/pair): the same answer. */
export const PairingAnswer = Schema.Struct({
  code: Schema.String,
  expiresAt: Schema.optionalKey(Schema.Number),
  qr: Schema.optionalKey(Schema.NullOr(Schema.String)),
  link: Schema.optionalKey(Schema.NullOr(Schema.String))
})
export type PairingAnswer = typeof PairingAnswer.Type

/** An invite or a new-computer code: the code, and its link when the server made one. */
const CodeAnswer = Schema.Struct({
  code: Schema.String,
  link: Schema.optionalKey(Schema.NullOr(Schema.String)),
  web: Schema.optionalKey(Schema.NullOr(Schema.String))
})
type CodeAnswer = typeof CodeAnswer.Type

// ---------- skills ----------

export const MemoryVersion = Schema.Struct({ id: Schema.String, title: Schema.String, text: Schema.String, by: Schema.String, at: Schema.Number })
export type MemoryVersion = typeof MemoryVersion.Type

/** The fields of a skill the editor and the "used by" field save (PATCH /api/memories/:id). */
interface SkillPatch {
  state?: "pending" | "active" | "forgotten"
  title?: string
  text?: string
  agents?: readonly string[]
}

// ---------- channels ----------

export const TelegramStatus = Schema.Struct({
  tokenSet: Schema.Boolean,
  fromEnv: Schema.Boolean,
  users: Schema.Number,
  agentId: Schema.NullOr(Schema.String),
  chosen: Schema.Boolean,
  pairing: Schema.NullOr(Schema.Struct({ code: Schema.String, until: Schema.Number }))
})
export type TelegramStatus = typeof TelegramStatus.Type

// ---------- connectors ----------

const SignedIn = Schema.Struct({ signedIn: Schema.Array(Schema.String), refused: Schema.Array(Schema.String), accounts: Schema.Record(Schema.String, Schema.String) })
const Tools = Schema.Struct({ tools: Schema.Array(ToolInfo), error: Schema.NullOr(Schema.String) })
const AuthorizeUrl = Schema.Struct({ authorizeUrl: Schema.NullOr(Schema.String) })
const Unknown = Schema.Unknown

/** What creates a server (POST /api/mcp). */
export interface NewMcpServer {
  projectId: string | null
  name: string
  command: string
  args: readonly string[]
  url: string
  env: Readonly<Record<string, string>>
  mode: "read" | "approve" | "auto"
  auth: "none" | "oauth"
  personal?: boolean // true: the person's own connector (a team: any member may), not the team's
}

/** What changes a server (PATCH /api/mcp/:id); `env` replaces the whole set of secrets. */
export interface McpServerPatch {
  name?: string
  command?: string
  args?: readonly string[]
  url?: string
  auth?: "none" | "oauth"
  mode?: "read" | "approve" | "auto"
  enabled?: boolean
  env?: Readonly<Record<string, string>>
}

export const settingsBApi = (client: Client) => ({
  // ----- phone (desktop mode: this computer's own phone link) and devices (a team server) -----
  devices: (local: boolean) => client.get(local ? "/api/phone/devices" : "/api/devices", DeviceList),
  /** A code for a phone on this network. Rejects with an EngineError whose body is `{ error: "no_network" }` when this computer has no address a phone reaches. */
  // From a browser (no device key to sign with): the password again, then a code for another device.
  verifyPairing: (password: string) => client.post("/api/web/pair", { password, verify: true }, Schema.Struct({ ok: Schema.Boolean })),
  pairWithPassword: (password: string, name: string | null) => client.post("/api/web/pair", { password, ...(name !== null && { name }) }, PairingAnswer),
  phonePairing: (name: string | null) => client.post("/api/phone/pairing", { name }, PairingAnswer),
  revokeDevice: (id: string, local: boolean) => client.remove(local ? `/api/phone/devices/${enc(id)}` : `/api/devices/${enc(id)}`),

  // ----- team (a team server only) -----
  team: () => client.get("/api/team", TeamView),
  setRole: (userId: string, role: string) => client.patch(`/api/team/members/${enc(userId)}`, { role }, Unknown),
  memberCode: (userId: string) => client.post(`/api/team/members/${enc(userId)}/code`, {}, CodeAnswer),
  removeMember: (userId: string) => client.remove(`/api/team/members/${enc(userId)}`),
  invite: (role: string, email: string) => client.post("/api/team/invitations", { role, email }, CodeAnswer),
  cancelInvite: (id: string) => client.remove(`/api/team/invitations/${enc(id)}`),

  // ----- skills (Zorel's are memories of kind "skill"; the others are SKILL.md files on this computer) -----
  memories: () => client.get("/api/memories", Schema.Array(Memory)),
  createSkill: (skill: { scope: string; title: string; text: string; agents: readonly string[] }) =>
    client.post("/api/memories", { scope: skill.scope, kind: "skill", title: skill.title, text: skill.text, agents: skill.agents }, Memory),
  patchSkill: (id: string, patch: SkillPatch) => client.patch(`/api/memories/${enc(id)}`, patch, Memory),
  skillVersions: (id: string) => client.get(`/api/memories/${enc(id)}/versions`, Schema.Array(MemoryVersion)),
  restoreSkillVersion: (id: string, versionId: string) => client.post(`/api/memories/${enc(id)}/restore`, { versionId }, Memory),
  fileSkills: () => client.get("/api/skills/files", Schema.Array(FileSkill)),
  /** Turns a file skill on or off for Zorel's agents; `agents` (with it on) limits who uses it. */
  pickFileSkill: (path: string, enabled: boolean, agents?: readonly string[]) =>
    client.patch("/api/skills/files", agents === undefined ? { path, enabled } : { path, enabled, agents }, Schema.Array(FileSkill)),
  setNativeSkills: (enabled: boolean) => client.put("/api/preferences/native-skills", { enabled }, Preferences),

  // ----- processes -----
  processes: () => client.get("/api/processes", ProcessList),
  processHistory: () => client.get("/api/processes/history", Schema.Array(UsageSample)),
  stopServer: (pid: number) => client.remove(`/api/processes/servers/${pid}`),
  closeSession: (key: string) => client.remove(`/api/processes/sessions/${enc(key)}`),
  closeConnection: (id: string) => client.remove(`/api/processes/connections/${enc(id)}`),
  closeTerminal: (chatId: string, terminalId: string) => client.remove(`/api/chats/${enc(chatId)}/terminals/${enc(terminalId)}`),
  /** Each chat's status as it changes (the agents working now); returns the stop function. */
  watchStatus: (onItem: (status: ChatStatus) => void, onError?: (error: Error) => void) => client.stream("subscribeStatus", undefined, ChatStatus, onItem, onError),
  /** Stops an agent's turn in its chat: the RPC the chat's Stop sends. */
  interrupt: (chatId: string) => client.rpc("interrupt", { chatId }, Schema.Unknown),

  // ----- names the screens show (chats, projects) -----
  chats: () => client.get("/api/chats", Schema.Array(Chat)),
  projects: () => client.get("/api/projects", Schema.Array(Project)),

  // ----- connectors and custom servers -----
  servers: () => client.get("/api/mcp", Schema.Array(McpServer)),
  addServer: (server: NewMcpServer) => client.post("/api/mcp", server, McpServer),
  patchServer: (id: string, patch: McpServerPatch) => client.patch(`/api/mcp/${enc(id)}`, patch, McpServer),
  removeServer: (id: string) => client.remove(`/api/mcp/${enc(id)}`),
  /** Connects to the server and lists its tools; `error` says why it could not. */
  testServer: (id: string) => client.get(`/api/mcp/${enc(id)}/tools`, Tools),
  /** The page to open in the browser to sign in (null when there is none). */
  signInServer: (id: string) => client.post(`/api/mcp/${enc(id)}/sign-in`, {}, AuthorizeUrl),
  connectServer: (id: string, env: Record<string, string>) => client.put(`/api/mcp/${enc(id)}/credentials`, { env }, Schema.Void),
  signedIn: () => client.get("/api/mcp/signed-in", SignedIn),
  google: () => client.get("/api/agenda/google", GoogleAccount),
  googleConnect: () => client.post("/api/agenda/google/connect", {}, GoogleConnect),
  googleDisconnect: () => client.remove("/api/agenda/google"),
  googleClient: () => client.get("/api/agenda/google/client", GoogleClientInfo),
  setGoogleClient: (clientId: string, clientSecret?: string) =>
    client.put("/api/agenda/google/client", clientSecret === undefined ? { clientId } : { clientId, clientSecret }, GoogleClientInfo),
  clearGoogleClient: () => client.remove("/api/agenda/google/client"),

  // ----- channels (Telegram) -----
  telegram: () => client.get("/api/channels/telegram", TelegramStatus),
  /** The bot's key goes to the engine, which keeps it in the keychain; an empty value removes it. */
  setTelegramToken: (value: string) => client.put("/api/keys/TELEGRAM_BOT_TOKEN", { value }, Unknown),
  telegramPair: () => client.post("/api/channels/telegram/pair", {}, TelegramStatus),
  telegramUnpair: () => client.remove("/api/channels/telegram/users"),
  setTelegramAgent: (agentId: string) => client.put("/api/channels/telegram/agent", { agentId }, TelegramStatus),

  // ----- default backup models (the preferences, models and accounts are part A's: engine.settings) -----
  setFailover: (failover: ReadonlyArray<{ model: string; accountId: string | null }>) => client.put("/api/preferences/failover", { failover }, Preferences),
  acceptFailoverTerms: () => client.post("/api/preferences/failover-terms", {}, Preferences)
})

type SettingsBApi = ReturnType<typeof settingsBApi>
