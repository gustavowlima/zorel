// An agent's own computer and its computer apps: the rules the screens decide with (GPUI zorel-model computer.rs).
// The choice, the lent folders and the apps are the agent's permissions; the state and the container engine are the
// engine's computer routes.
import type { AgentApp, ComputerState, ComputerStatus } from "./types.ts"

export type OwnComputerChoice = "none" | "container" | "host"
export type ComputerStateName = ComputerState["state"]

/** Most folders of this computer lent to one agent's computer (the contract's limit). */
export const MAX_LENT = 10
/** The contract's rule for an app name: 1 to 100 characters, trimmed. */
const MAX_APP_NAME = 100

/** Whether the choice needs a warning: this computer with no sandbox, or a container with no engine to run it. Until the engine has answered (null) a container is not called wrong. */
export const ownWarns = (own: OwnComputerChoice, engine: ComputerStatus | null): boolean =>
  own === "host" || (own === "container" && engine !== null && engine.engine === null)

/** Start is offered when the computer is off or stopped. */
export const canStart = (state: ComputerStateName) => state === "off" || state === "stopped"
/** Restart is offered when it runs or is stopped (an off one is started instead). */
export const canRestart = (state: ComputerStateName) => state === "running" || state === "stopped"
/** Erase is offered for anything that exists. */
export const canErase = (state: ComputerStateName) => state !== "off"
/** It is changing by itself (getting its system, starting): the screen looks again every few seconds, and only then. */
export const isChanging = (state: ComputerStateName) => state === "pulling" || state === "starting"

/** `lent` with `path` added. null when the path is blank, already lent, or the limit is reached: nothing changes. */
export function withLent(lent: readonly string[], path: string): string[] | null {
  const trimmed = path.trim()
  if (trimmed === "" || lent.length >= MAX_LENT || lent.includes(trimmed)) return null
  return [...lent, trimmed]
}
export const withoutLent = (lent: readonly string[], path: string): string[] => lent.filter((p) => p !== path)

/** Two app names are the same app: case and the spaces at the ends do not count. */
const sameApp = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
const hasApp = (apps: readonly AgentApp[], name: string) => apps.some((a) => sameApp(a.name, name))

/** The apps with `name` toggled: taken out when chosen, added (read only) when not. null when a new name is not a valid app name. */
export function toggleApp(apps: readonly AgentApp[], name: string): AgentApp[] | null {
  if (hasApp(apps, name)) return apps.filter((a) => !sameApp(a.name, name))
  const trimmed = name.trim()
  if (trimmed === "" || trimmed.length > MAX_APP_NAME) return null
  return [...apps, { name: trimmed, level: "read" }]
}

/** The apps with the one named set to `level`; the others stay as they are. */
export const setLevel = (apps: readonly AgentApp[], name: string, level: AgentApp["level"]): AgentApp[] =>
  apps.map((a) => (sameApp(a.name, name) ? { ...a, level } : a))

interface PickerRow {
  name: string
  open: boolean
  chosen: boolean
}
interface Picker {
  rows: PickerRow[]
  /** The search itself, when no app is listed under that name (it can be added as it is). */
  typed: string | null
}

/** The picker's apps: the open ones first, then by name, each once (the installed spelling wins over a running one), filtered by `query` (case does not count). */
export function picker(running: readonly string[], installed: readonly string[], chosen: readonly AgentApp[], query: string): Picker {
  const open = (name: string) => running.some((r) => sameApp(r, name))
  const byKey = new Map<string, string>()
  for (const name of [...running, ...installed]) byKey.set(name.trim().toLowerCase(), name.trim())
  const apps = [...byKey.values()].sort((a, b) => Number(open(b)) - Number(open(a)) || a.toLowerCase().localeCompare(b.toLowerCase()))
  const typed = query.trim()
  const needle = typed.toLowerCase()
  const rows = apps.filter((n) => needle === "" || n.toLowerCase().includes(needle)).map((name) => ({ name, open: open(name), chosen: hasApp(chosen, name) }))
  const unlisted = typed !== "" && !apps.some((n) => sameApp(n, typed))
  return { rows, typed: unlisted && typed.length <= MAX_APP_NAME ? typed : null }
}
