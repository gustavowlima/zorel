// Who may do what with an artifact (spec 044 "Access and sharing"): one pure function, so the matrix is a table test.
// The service feeds it the facts (does this person read the chat, does this agent reach the artifact); it never asks
// the database itself. "none" is what a caller turns into not-found, so a private file is never confirmed to exist.
import type { AccessLevel } from "@zorel/contracts/artifacts"
import type { Principal } from "./service.ts"

export interface AccessRow {
  readonly ownerType: "person" | "agent"
  readonly ownerId: string
  readonly source: "attachment" | "page" | "file" | "own"
  readonly workspaceLevel: AccessLevel
  readonly agentsLevel: AccessLevel
}
export interface ShareEntry { readonly subject: "person" | "agent"; readonly subjectId: string; readonly level: "view" | "comment" | "edit" }
export interface AccessFacts {
  /** The principal is a person who reads the artifact's chat (visibility.ts), or an agent taking part in it. */
  readonly inChat: boolean
  /** An agent only: it reaches the artifact by its chat, its project (when agents have a level), or by making it. */
  readonly agentReaches: boolean
}

const RANK: Readonly<Record<AccessLevel, number>> = { none: 0, view: 1, comment: 2, edit: 3 }
export const maxLevel = (...levels: ReadonlyArray<AccessLevel>): AccessLevel => levels.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "none")
export const atLeast = (level: AccessLevel, need: "view" | "comment" | "edit") => RANK[level] >= RANK[need]

export const levelOf = (row: AccessRow, shares: ReadonlyArray<ShareEntry>, who: Principal, facts: AccessFacts): AccessLevel => {
  // Where it lives, readers keep access: a chat's own artifact is worked on by that chat, its files are only seen.
  const chatBase: AccessLevel = facts.inChat ? (row.source === "own" ? "edit" : "view") : "none"
  const named = shares.find((s) => s.subject === who.type && s.subjectId === who.id)?.level ?? "none"
  if (who.type === "agent") {
    if (!facts.agentReaches) return "none" // an agent never gains reach from a share row: sharing only widens for people
    const made: AccessLevel = row.ownerType === "agent" && row.ownerId === who.id ? "edit" : "none"
    return maxLevel(made, chatBase, named, row.agentsLevel)
  }
  const creator = row.ownerType === "person" && row.ownerId === who.id
  // Admins and the creator always edit. An admin does not open other people's private chat files (visibility.ts).
  if (creator || (who.role !== "member" && (row.source === "own" || facts.inChat))) return "edit"
  return maxLevel(chatBase, named, row.workspaceLevel)
}
