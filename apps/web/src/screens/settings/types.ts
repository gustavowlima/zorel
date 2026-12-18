// The engine's shapes as the settings screens read them, taken from the typed client so no component imports the contract.
import type { Engine } from "@zorel/client"

type Api = Engine["settings"]
export type Account = Awaited<ReturnType<Api["accounts"]>>[number]
export type KeyInfo = Awaited<ReturnType<Api["keys"]>>[number]
export type CliState = Awaited<ReturnType<Api["clis"]>>[number]
export type ModelInfo = Awaited<ReturnType<Api["models"]>>[number]
export type Preferences = Awaited<ReturnType<Api["preferences"]>>
export type TimeProfile = Preferences["timeProfile"]
export type AuditPage = Awaited<ReturnType<Api["audit"]>>
export type AuditEntry = AuditPage["entries"][number]
export type StorageStatus = Awaited<ReturnType<Engine["artifacts"]["storage"]>>
export type StorageReport = Awaited<ReturnType<Api["storage"]>>
export type ComputerStatus = Awaited<ReturnType<Api["computer"]>>
export type ComputerState = Awaited<ReturnType<Api["computerState"]>>
export type DesktopStatus = Awaited<ReturnType<Api["desktop"]>>
export type InstalledApp = Awaited<ReturnType<Api["installedApps"]>>[number]
export type ImportState = Awaited<ReturnType<Api["importState"]>>
/** An app an agent may use: read only, or read and use. */
export interface AgentApp {
  name: string
  level: "read" | "use"
}
