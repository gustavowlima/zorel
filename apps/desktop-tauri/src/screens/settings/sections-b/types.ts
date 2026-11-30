// The plain types of the engine's answers that part B shows, taken from the typed calls (components never import
// the contract or effect: spec 036 D5).
import type { Engine } from "@zorel/client"

type B = Engine["settingsB"]
type Item<T> = T extends ReadonlyArray<infer U> ? U : never
type Answer<K extends keyof B> = B[K] extends (...args: never[]) => Promise<infer R> ? R : never

export type DeviceList = Answer<"devices">
export type DeviceRow = DeviceList["devices"][number]
export type PairingAnswer = Answer<"phonePairing">
export type TeamView = Answer<"team">
export type Memory = Item<Answer<"memories">>
export type MemoryVersion = Item<Answer<"skillVersions">>
export type FileSkill = Item<Answer<"fileSkills">>
export type ProcessList = Answer<"processes">
export type UsageSample = Item<Answer<"processHistory">>
export type Chat = Item<Answer<"chats">>
export type Project = Item<Answer<"projects">>
export type McpServer = Item<Answer<"servers">>
export type ToolInfo = Answer<"testServer">["tools"][number]
export type SignedIn = Answer<"signedIn">
export type GoogleAccount = Answer<"google">
export type GoogleClientInfo = Answer<"googleClient">
export type TelegramStatus = Answer<"telegram">
export type Preferences = Awaited<ReturnType<Engine["settings"]["preferences"]>>
export type ModelInfo = Item<Awaited<ReturnType<Engine["settings"]["models"]>>>
export type ProviderAccount = Item<Awaited<ReturnType<Engine["settings"]["accounts"]>>>
export type Target = { model: string; accountId: string | null }
export type Agent = Item<Awaited<ReturnType<Engine["agents"]["list"]>>>
export type NewMcpServer = Parameters<B["addServer"]>[0]
export type McpServerPatch = Parameters<B["patchServer"]>[1]
export type ChatStatus = Parameters<Parameters<B["watchStatus"]>[0]>[0]
