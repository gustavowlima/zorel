// The rules of the memory screens that are not drawing (spec 036; the port of what apps/desktop/src/screens/memory keeps
// beside its views): who owns a scope and what it is called, which facts a tab lists and in which groups, what teaching
// adds to, which facts wait for a decision, how pages are searched and ordered, and what the map offers to connect.
import { locale, t } from "@zorel/i18n"
import { m } from "./messages"
import type { MapData, Memory, Owners, Page, Point } from "./types"

/** Days after which an active fact that nobody confirmed asks to be reviewed. */
export const STALE_DAYS = 60
export const DAY_MS = 86_400_000
/** How many facts an owner's group shows on All before "See all". */
const GROUP_LIMIT = 3
/** The tabs that are not an owner: All, About you, Forgotten. Any other tab is an owner's scope. */
export const TABS = ["all", "user", "forgotten"] as const

export const isFact = (m: Memory) => m.kind === "fact"
/** Active and not confirmed for STALE_DAYS. */
export const isStale = (m: Memory, now: number) => m.state === "active" && now - m.confirmedAt > STALE_DAYS * DAY_MS
/** Learned today: an agent kept it at once, less than a day ago. It has Undo, and its own group in an owner's view. */
export const justLearned = (m: Memory, now: number) => m.origin === "auto" && now - m.createdAt < DAY_MS
export const isEssential = (m: Memory) => m.essential === true

const isTab = (tab: string) => (TABS as readonly string[]).includes(tab)
/** Where Teach adds a fact: the owner in view, or you (on All with no filter). */
export const teachScope = (tab: string) => (isTab(tab) ? "user" : tab)
/** The owner filter set on All: a project's or an agent's scope (null: All, About you or Forgotten). */
export const ownerFilter = (tab: string): string | null => (isTab(tab) ? null : tab)

const agentOf = (scope: string, owners: Owners) => owners.agents.find((a) => a.id === scope.slice("agent:".length))
const agentName = (id: string | null | undefined, owners: Owners) => owners.agents.find((a) => a.id === id)?.name ?? t("scope.unknown")

/** Whose a scope is, in words: about you, an agent's notes, a project. */
export function ownerName(scope: string, owners: Owners): string {
  if (scope === "user") return t("memory.aboutYou")
  if (scope.startsWith("agent:")) {
    const agent = agentOf(scope, owners)
    return agent ? t("memory.notesOf", { name: agent.name }) : t("scope.unknown")
  }
  const id = scope.startsWith("project:") ? scope.slice("project:".length) : scope
  return owners.projects.find((p) => p.id === id)?.name ?? scope
}

/** A scope's label on the map: "Every chat", "Project · name", "Agent · name", or "Removed" for one that is gone. */
export function scopeLabel(scope: string, owners: Owners): string {
  if (scope === "user") return t("scope.user")
  if (scope.startsWith("agent:")) {
    const agent = agentOf(scope, owners)
    return agent ? t("scope.agent", { name: agent.name }) : t("scope.unknown")
  }
  const id = scope.startsWith("project:") ? scope.slice("project:".length) : scope
  const project = owners.projects.find((p) => p.id === id)
  return project ? t("scope.project", { name: project.name }) : t("scope.unknown")
}

/** Where a fact (or a page) can go: you, a project or a teammate's notes. Never where it is; never a built-in or archived agent. */
export function destinations(current: string, owners: Owners): string[] {
  return [
    "user",
    ...owners.projects.map((p) => `project:${p.id}`),
    ...owners.agents.filter((a) => !a.builtin && a.archivedAt === null).map((a) => `agent:${a.id}`)
  ].filter((scope) => scope !== current)
}

/** Who sees an owner's facts, in words. */
export function whoSees(scope: string, owners: Owners): string {
  if (scope === "user") return t("memory.seenByAll")
  if (scope.startsWith("agent:")) return t("memory.seenByAgent", { name: agentName(scope.slice("agent:".length), owners) })
  return t("memory.seenByProject", { name: ownerName(scope, owners) })
}

/** A group's title on All: "About you", a project's name, or an agent's work notes. */
export const groupTitle = (scope: string, owners: Owners) =>
  scope.startsWith("agent:") ? t("memory.workNotes", { name: agentName(scope.slice("agent:".length), owners) }) : ownerName(scope, owners)

/** The rule beside a group's title (who sees it). */
const groupRule = (scope: string, owners: Owners) =>
  scope === "user"
    ? t("memory.visibleToAll")
    : scope.startsWith("agent:")
      ? t("memory.onlyAgentSees", { name: agentName(scope.slice("agent:".length), owners) })
      : whoSees(scope, owners)

/** Teach's placeholder names the owner it adds to. */
export function teachHint(tab: string, owners: Owners): string {
  const scope = teachScope(tab)
  if (scope === "user") return t("memory.teachYou")
  if (scope.startsWith("agent:")) return t("memory.teachAgent", { name: agentName(scope.slice("agent:".length), owners) })
  return t("memory.teachAbout", { name: ownerName(scope, owners) })
}

/** The owners other than you that hold facts not forgotten: the projects, then the agents' notes, each sorted. */
export function ownersOf(facts: readonly Memory[]): string[] {
  const scopes = facts.filter((m) => m.state !== "forgotten" && m.scope !== "user").map((m) => m.scope)
  const sorted = [...new Set(scopes)].sort((a, b) => Number(a.startsWith("agent:")) - Number(b.startsWith("agent:")) || (a < b ? -1 : a > b ? 1 : 0))
  return sorted
}

/** Facts kept (active) for a scope, or for every owner with "all". */
export const kept = (facts: readonly Memory[], scope: string) => facts.filter((m) => (scope === "all" || m.scope === scope) && m.state === "active").length

/** One group of the list: its title, the hint beside it, its facts, and the filter its "See all" sets. */
export interface Group {
  key: string
  title: string
  hint: string
  facts: Memory[]
  more: { scope: string; count: number } | null
}

/** The groups of the tab in view, with the search applied (`query` is the person's words, in any case). */
export function buildGroups(facts: readonly Memory[], tab: string, query: string, now: number, owners: Owners): Group[] {
  const q = query.trim().toLowerCase()
  const found = (m: Memory) => q === "" || m.text.toLowerCase().includes(q)
  if (tab === "forgotten") {
    const gone = facts.filter((m) => m.state === "forgotten").filter(found)
    return gone.length ? [{ key: "forgotten", title: t("memory.forgottenCount", { count: gone.length }), hint: t("memory.forgottenSub"), facts: gone, more: null }] : []
  }
  const active = facts.filter((m) => m.state === "active").filter(found)
  if (tab === "all") {
    return ["user", ...ownersOf(facts)].flatMap((scope): Group[] => {
      const mine = active.filter((m) => m.scope === scope)
      if (mine.length === 0) return []
      // Pinned first; the sort is stable, so the engine's order holds within each part.
      const ordered = [...mine].sort((a, b) => Number(isEssential(b)) - Number(isEssential(a)))
      const whole = ordered.length <= GROUP_LIMIT + 1 // "See all" in the place of one row would hide it for nothing
      return [
        {
          key: scope,
          title: groupTitle(scope, owners),
          hint: groupRule(scope, owners),
          facts: whole ? ordered : ordered.slice(0, GROUP_LIMIT),
          more: whole ? null : { scope, count: ordered.length }
        }
      ]
    })
  }
  const mine = active.filter((m) => m.scope === tab)
  const always = mine.filter(isEssential)
  const rest = mine.filter((m) => !isEssential(m))
  const today = rest.filter((m) => justLearned(m, now))
  const others = rest.filter((m) => !justLearned(m, now))
  return (
    [
      ["always", always, "memory.alwaysTitle", "memory.alwaysHint"],
      ["today", today, "memory.todayTitle", "memory.todayHint"],
      ["others", others, "memory.othersTitle", "memory.othersHint"]
    ] as const
  )
    .filter(([, list]) => list.length > 0)
    .map(([key, list, title, hint]) => ({ key, title: t(title), hint: t(hint), facts: list, more: null }))
}

/** Why a change to a fact was refused, in words: the same text as another memory's says so (the engine's Conflict). */
export const refusalNote = (tag: string | undefined) => (tag === "Conflict" ? t("knowledge.sameText") : t("knowledge.saveFailed"))

/** Why a sentence was not kept: its words held by something that is not a fact, its owner gone, or the engine could not save it. */
export const teachNote = (tag: string | undefined) => (tag === "Conflict" ? m("teachTaken") : tag === "BadRequest" ? m("teachRefused") : m("teachFailed"))

/** "12 Nov" / "Nov 12", the way the language writes it. */
export const dayMonth = (at: number) => new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short" }).format(at)

/** The pages the list shows: one scope (or every one), the ones whose title or text hold the query, pinned first then newest. */
export function shownPages(pages: readonly Page[], query: string, scope: string): Page[] {
  const q = query.trim().toLowerCase()
  return pages
    .filter((p) => scope === "" || p.scope === scope)
    .filter((p) => q === "" || `${p.title} ${p.body}`.toLowerCase().includes(q))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt)
}

/** A page as it is read: a body that opens with the page's own title does not say it twice. */
export function pageText({ title, body }: Pick<Page, "title" | "body">): string {
  const [first = "", ...rest] = body.trimStart().split("\n")
  return first.startsWith("# ") && first.slice(2).trim().toLowerCase() === title.trim().toLowerCase() ? rest.join("\n").trimStart() : body
}

/** The scopes pages are in, sorted, for the filter. */
export const pageScopes = (pages: readonly Page[]) => [...new Set(pages.map((p) => p.scope))].sort()

/** What saving a page sends: its title (trimmed) and its body as Markdown. */
export const pageSaveBody = (title: string, body: string) => ({ title: title.trim(), body })

const sameWords = (name: string): Set<string> =>
  new Set(
    name
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 3)
  )

/**
 * What "Connect to another project" offers a point: other projects' points (never yours, never its own owner's, never
 * one already linked), the ones sharing a word with it first then the heavier, thirty at most. Empty when there is none.
 */
export function connectOptions(point: Point, links: MapData["links"], all: readonly Point[]): Point[] {
  const words = sameWords(point.name)
  const shares = (other: Point) => [...sameWords(other.name)].some((w) => words.has(w))
  const linked = new Set(links.filter((l) => l.a === point.id || l.b === point.id).map((l) => (l.a === point.id ? l.b : l.a)))
  return all
    .filter((other) => other.scope !== point.scope && other.scope !== "user" && !linked.has(other.id))
    .sort((a, b) => Number(shares(b)) - Number(shares(a)) || b.weight - a.weight)
    .slice(0, 30)
}
