// Folder access as pure functions (spec 044, "Folders"): the level a principal gets from a folder and its ancestors, the grants a
// folder chain gives (for "inherited from" and for the widening check), and who would gain access by a move. No database here.
import type { AccessGain } from "@zorel/contracts/artifact-folders"
import type { AccessLevel } from "@zorel/contracts/artifacts"
import { maxLevel } from "./access.ts"
import type { FolderNode } from "./folder-tree.ts"
import type { Principal } from "./service.ts"

export interface AccessNode extends FolderNode { readonly workspaceLevel: AccessLevel; readonly agentsLevel: AccessLevel }
export interface FolderShare { readonly folderId: string; readonly subject: "person" | "agent"; readonly subjectId: string; readonly level: "view" | "comment" | "edit" }
export interface FolderFacts { readonly all: ReadonlyArray<AccessNode>; readonly shares: ReadonlyArray<FolderShare> }

/** The folder and its ancestors, the folder first. Bounded, so a broken chain cannot loop. */
export const chainOf = (all: ReadonlyArray<AccessNode>, id: string | null): AccessNode[] => {
  const byId = new Map(all.map((f) => [f.id, f]))
  const chain: AccessNode[] = []
  for (let at = id; at !== null && chain.length <= all.length; ) {
    const node = byId.get(at)
    if (!node) break
    chain.push(node)
    at = node.parentId
  }
  return chain
}

/**
 * What a principal reaches through a folder and its ancestors. The creator edits; with `admin` an admin edits too (the folder's own
 * level), without it an admin is a plain member (what an artifact inherits: the admin rule of artifacts stays its own).
 * Agents get the agents level and their own row; whether an agent reaches the artifact at all is the artifact's rule (levels.ts).
 */
export const folderLevel = (facts: FolderFacts, id: string | null, who: Principal, admin: boolean): AccessLevel =>
  chainOf(facts.all, id).reduce<AccessLevel>((level, node) => {
    const named = facts.shares.find((s) => s.folderId === node.id && s.subject === who.type && s.subjectId === who.id)?.level ?? "none"
    if (who.type === "agent") return maxLevel(level, node.agentsLevel, named)
    const rank: AccessLevel = node.createdBy === who.id || (admin && who.role !== "member") ? "edit" : "none"
    return maxLevel(level, rank, node.workspaceLevel, named)
  }, "none")

export interface Grant extends AccessGain { readonly folderId: string; readonly from: string }

/** Every grant of a folder chain: its creators, the workspace and agents levels, and the named rows. */
export const grantsOf = (facts: FolderFacts, id: string | null): Grant[] =>
  chainOf(facts.all, id).flatMap((node) => {
    const at = { folderId: node.id, from: node.name }
    const levels = (["workspace", "agents"] as const).flatMap((subject) => {
      const level = subject === "workspace" ? node.workspaceLevel : node.agentsLevel
      return level === "none" ? [] : [{ subject, level, ...at }]
    })
    const rows = facts.shares.filter((s) => s.folderId === node.id).map((s) => ({ subject: s.subject, id: s.subjectId, level: s.level, ...at }))
    return [{ subject: "person" as const, id: node.createdBy, level: "edit" as const, ...at }, ...levels, ...rows]
  })

const keyOf = (g: { subject: string; id?: string | undefined }) => `${g.subject}:${g.id ?? ""}`

/** The destination's grants that are above what `have` already gives the same subject: who would read (or edit) more after a move. */
export const gainsOf = (dest: ReadonlyArray<AccessGain>, have: ReadonlyArray<AccessGain>): AccessGain[] => {
  const best = (list: ReadonlyArray<AccessGain>) => {
    const out = new Map<string, AccessGain>()
    for (const g of list) {
      const was = out.get(keyOf(g))
      if (!was || maxLevel(was.level, g.level) !== was.level) out.set(keyOf(g), { subject: g.subject, ...(g.id !== undefined && { id: g.id }), level: g.level })
    }
    return out
  }
  const now = best(have)
  return [...best(dest).values()].filter((g) => maxLevel(now.get(keyOf(g))?.level ?? "none", g.level) !== (now.get(keyOf(g))?.level ?? "none"))
}

/** What an artifact (or folder) already gives, from its own sharing: the owner, the two base levels and its rows. */
export const ownGrants = (own: { readonly ownerId: string; readonly workspaceLevel: AccessLevel; readonly agentsLevel: AccessLevel }, rows: ReadonlyArray<{ subject: "person" | "agent"; subjectId: string; level: "view" | "comment" | "edit" }>): AccessGain[] => [
  { subject: "person", id: own.ownerId, level: "edit" },
  ...(own.workspaceLevel === "none" ? [] : [{ subject: "workspace" as const, level: own.workspaceLevel }]),
  ...(own.agentsLevel === "none" ? [] : [{ subject: "agents" as const, level: own.agentsLevel }]),
  ...rows.map((r) => ({ subject: r.subject, id: r.subjectId, level: r.level }))
]
