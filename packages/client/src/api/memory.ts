// The engine's memory endpoints (spec 036 phase 2): facts, the map and the knowledge pages, plus the small lists that name
// an owner (agents, projects) and a chat a fact came from. Effect stays here: a screen gets plain values and Promises.
import { Memory, MemoryMap, Page } from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client.ts"

// Only what a name needs: the engine's own schemas are wider, and a struct decodes the fields it lists.
const AgentRef = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  builtin: Schema.optionalKey(Schema.NullOr(Schema.String)),
  archivedAt: Schema.NullOr(Schema.Number)
})
const ProjectRef = Schema.Struct({ id: Schema.String, name: Schema.String })
const ChatRef = Schema.Struct({ id: Schema.String, title: Schema.String })
const PageVersion = Schema.Struct({ id: Schema.String, n: Schema.Number, title: Schema.String, body: Schema.String, by: Schema.String, at: Schema.Number })

/** What changing a fact can send (the engine's `MemoryPatch`). */
interface MemoryPatch {
  scope?: string
  state?: "pending" | "active" | "forgotten"
  title?: string
  text?: string
  essential?: boolean
  agents?: string[]
}

/** What changing a page can send (the engine's `PagePatch`). */
interface PagePatch {
  title?: string
  body?: string
  pinned?: boolean
}

export const memoryApi = (client: Client) => ({
  /** Every memory (facts and skills), whatever its state. */
  list: () => client.get("/api/memories", Schema.Array(Memory)),
  /** The map of an owner's facts: "" for every owner. */
  map: (scope: string) => client.get(`/api/memories/map?scope=${encodeURIComponent(scope)}`, MemoryMap),
  teach: (scope: string, text: string) => client.post("/api/memories", { scope, kind: "fact", title: "", text }, Memory),
  update: (id: string, patch: MemoryPatch) => client.patch(`/api/memories/${encodeURIComponent(id)}`, patch, Memory),
  /** Delete for good: the engine only accepts a forgotten one. */
  remove: (id: string) => client.remove(`/api/memories/${encodeURIComponent(id)}`),
  /** A bridge between two projects' points. */
  connect: (a: string, b: string) => client.post("/api/memories/map/links", { a, b }, Schema.Unknown).then(() => undefined),
  disconnect: (a: string, b: string) => client.post("/api/memories/map/links/remove", { a, b }, Schema.Unknown).then(() => undefined),

  pages: () => client.get("/api/pages", Schema.Array(Page)),
  createPage: (scope: string, title: string, body: string) => client.post("/api/pages", { scope, title, body }, Page),
  updatePage: (id: string, patch: PagePatch) => client.patch(`/api/pages/${encodeURIComponent(id)}`, patch, Page),
  removePage: (id: string) => client.remove(`/api/pages/${encodeURIComponent(id)}`),
  pageVersions: (id: string) => client.get(`/api/pages/${encodeURIComponent(id)}/versions`, Schema.Array(PageVersion)),
  restorePage: (id: string, n: number) => client.post(`/api/pages/${encodeURIComponent(id)}/versions/${n}/restore`, {}, Page),

  /** The names an owner or a chat goes by. */
  agents: () => client.get("/api/agents", Schema.Array(AgentRef)),
  projects: () => client.get("/api/projects", Schema.Array(ProjectRef)),
  chats: () => client.get("/api/chats", Schema.Array(ChatRef))
})
