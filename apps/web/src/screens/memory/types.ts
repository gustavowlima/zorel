// The plain shapes this screen reads, taken from the typed calls (the screen never imports the contracts).
import type { engine } from "../../engine"

type Calls = typeof engine.memory
export type Memory = Awaited<ReturnType<Calls["list"]>>[number]
export type MapData = Awaited<ReturnType<Calls["map"]>>
export type Point = MapData["points"][number]
type MapLink = MapData["links"][number]
export type Page = Awaited<ReturnType<Calls["pages"]>>[number]
export type PageVersion = Awaited<ReturnType<Calls["pageVersions"]>>[number]
export type AgentRef = Awaited<ReturnType<Calls["agents"]>>[number]
export type ProjectRef = Awaited<ReturnType<Calls["projects"]>>[number]
export type ChatRef = Awaited<ReturnType<Calls["chats"]>>[number]

/** Whose a scope is, by name: the agents, the projects, and the chats a fact was learned in. */
export interface Owners {
  agents: readonly AgentRef[]
  projects: readonly ProjectRef[]
  chats: readonly ChatRef[]
}
export const noOwners: Owners = { agents: [], projects: [], chats: [] }
