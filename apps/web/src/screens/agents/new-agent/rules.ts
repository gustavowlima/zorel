// The New agent modal's pure rules (spec 042): which templates show for a query and a category, how a template or a
// draft fills the one form, and the field-source rule: a field the person edited ("mine") is never overwritten by a draft.
import type { AgentTemplate, DraftedAgent, DraftLocked, TemplateCategory } from "@zorel/client"
import type { Access, Effort } from "../types"

export type FieldKey = "name" | "title" | "description" | "instructions" | "model" | "effort" | "access" | "web" | "browser"
export type Source = "empty" | "draft" | "mine"

export interface Fields {
  name: string
  title: string
  description: string
  instructions: string
  model: string
  effort: Effort | null
  access: Access
  web: boolean
  browser: boolean
  grants?: Record<string, "none" | "read" | "write">
}
export type Sources = Record<FieldKey, Source>

/** The order a draft fills the form in (one field after the other). */
export const FILL_ORDER: readonly FieldKey[] = ["name", "title", "description", "instructions", "model", "effort", "access", "web", "browser"]
/** The fields a redo sends as `locked` (the draft route takes these). */
const LOCKABLE = ["name", "title", "description", "instructions", "model", "effort", "access"] as const

export const blankFields = (model: string): Fields => ({ name: "", title: "", description: "", instructions: "", model, effort: null, access: "workspace", web: true, browser: false })
export const emptySources = (): Sources => Object.fromEntries(FILL_ORDER.map((k) => [k, "empty"])) as Sources

/** A draft's values as the form's fields. Full access is never offered here: it falls back to workspace. */
export const fieldsOfDraft = (d: DraftedAgent): Fields => ({
  name: d.name,
  title: d.title,
  description: d.description,
  instructions: d.instructions,
  model: d.model,
  effort: d.effort,
  access: d.access === "ask" ? "ask" : "workspace",
  web: d.permissions.web,
  browser: d.permissions.browser,
  // A suggestion may narrow access. Writing to a connector requires an explicit choice in the editor.
  grants: Object.fromEntries(Object.entries(d.permissions.grants).map(([id, level]) => [id, level === "none" ? "none" : "read"]))
})

/** The fields a reply may change: every one the person has not made theirs, and that differs. */
export const changedKeys = (fields: Fields, sources: Sources, reply: Fields): FieldKey[] =>
  FILL_ORDER.filter((k) => sources[k] !== "mine" && reply[k] !== fields[k])

/** One field from the reply, unless the person has made it theirs meanwhile. */
export function applyOne(state: { fields: Fields; sources: Sources }, key: FieldKey, reply: Fields): { fields: Fields; sources: Sources } {
  if (state.sources[key] === "mine") return state
  return { fields: { ...state.fields, [key]: reply[key] }, sources: { ...state.sources, [key]: "draft" } }
}

/** A whole reply at once: fills `empty` and `draft` fields, never a `mine` one. */
export function mergeDraft(fields: Fields, sources: Sources, reply: Fields): { fields: Fields; sources: Sources } {
  return changedKeys(fields, sources, reply).reduce((state, key) => applyOne(state, key, reply), { fields, sources })
}

/** What a redo sends as `locked`: the person's own values, as they are (an emptied field stays theirs). */
export function lockedOf(fields: Fields, sources: Sources): DraftLocked | undefined {
  const mine = LOCKABLE.filter((k) => sources[k] === "mine" && !(typeof fields[k] === "string" && (fields[k] as string).trim() === "" && k !== "model"))
  if (mine.length === 0) return undefined
  return Object.fromEntries(mine.map((k) => [k, typeof fields[k] === "string" ? (fields[k] as string).trim() : fields[k]])) as DraftLocked
}

/** Create needs a name and instructions or a description, and no draft on its way. */
export const canCreate = (f: Fields, drafting: boolean): boolean => !drafting && f.name.trim() !== "" && (f.instructions.trim() !== "" || f.description.trim() !== "")

/** The form a template opens: its values, the role and line in the person's language. */
export const fieldsOfTemplate = (tpl: AgentTemplate, model: string, text: (key: string) => string): Fields => ({
  name: tpl.name,
  title: text(tpl.role),
  description: text(tpl.line),
  instructions: tpl.instructions,
  model,
  effort: null,
  access: tpl.access,
  web: tpl.web,
  browser: tpl.browser
})

/** POST /api/agents's body. Instructions fall back to the description (the engine needs some). */
export function createPayload(f: Fields, extra: { knowledge?: "read" | "write"; memory?: "ask" } = {}) {
  const description = f.description.trim()
  return {
    name: f.name.trim(),
    title: f.title.trim(),
    description,
    instructions: f.instructions.trim() || description,
    model: f.model,
    effort: f.effort,
    access: f.access,
    permissions: { web: f.web, browser: f.browser, grants: f.grants ?? {}, always: [] },
    ...(extra.knowledge ? { knowledge: extra.knowledge } : {}),
    ...(extra.memory ? { memory: extra.memory } : {})
  }
}

interface Server {
  id: string
  name: string
  enabled: boolean
  projectId: string | null
  mode: string
}
/** The connectors an agent may be given: the ones that are on, for everyone or of its project. */
export const connectorsFor = <S extends Server>(servers: readonly S[], projectId: string | null): S[] => servers.filter((s) => s.enabled && (s.projectId === null || s.projectId === projectId))
export const connectorOf = (s: Server) => ({ id: s.id, name: s.name, connected: true, readOnly: s.mode === "read" })

// ---------- browse ----------

export interface TemplateView {
  tpl: AgentTemplate
  color: string
  role: string
  line: string
  tags: string[]
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()

/** Whether a template matches the typed words: its role, name, line or tags hold every word. */
export function matches(view: TemplateView, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const hay = fold([view.role, view.tpl.name, view.line, ...view.tags].join(" "))
  return words.every((w) => hay.includes(w))
}

export type Group = { category: TemplateCategory | null; items: TemplateView[] }

/** "All" with no query: one group per category, in the catalog's order (empty ones left out). A chip or a query: one flat group. */
export function groupsOf(views: readonly TemplateView[], categories: readonly TemplateCategory[], category: TemplateCategory | "all", query: string): Group[] {
  const shown = views.filter((v) => (category === "all" || v.tpl.category === category) && matches(v, query))
  if (category !== "all" || query.trim() !== "") return [{ category: null, items: shown }]
  return categories.map((c) => ({ category: c, items: shown.filter((v) => v.tpl.category === c) })).filter((g) => g.items.length > 0)
}

/** The text split around the first match of the query (the card marks it). */
export function splitMatch(text: string, query: string): [string, string, string] | null {
  const q = query.trim()
  if (q === "") return null
  // Folded one character at a time, so positions match the original text (é → e keeps one character).
  const at = text.split("").map(fold).join("").indexOf(fold(q))
  return at < 0 ? null : [text.slice(0, at), text.slice(at, at + q.length), text.slice(at + q.length)]
}
