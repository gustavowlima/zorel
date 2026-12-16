// The access facts of one artifact for one principal, and the level they give (access.ts). The only module that asks
// the store who reads a chat or which project an agent works in.
import type { AccessLevel } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { Store } from "../db.ts"
import { viewerScope } from "../visibility.ts"
import { type AccessRow, levelOf, maxLevel, type ShareEntry } from "./access.ts"
import { folderLevel } from "./folder-grants.ts"
import type { Deps } from "./deps.ts"
import type { ArtifactRow } from "./repo.ts"
import type { Principal } from "./service.ts"

type Row = Pick<ArtifactRow, "ownerType" | "ownerId" | "source" | "workspaceLevel" | "agentsLevel" | "chatId" | "projectId" | "parentId" | "folderId">

/** Whether a person reads this chat (visibility.ts), by id. */
export const readsChat = (d: Deps, who: Extract<Principal, { type: "person" }>, chatId: string | null) =>
  Effect.gen(function* () {
    if (chatId === null) return false
    const access = yield* d.store.chatAccess(chatId)
    if (!access) return false
    return (yield* viewerScope({ id: who.id, role: who.role })).chat(access)
  }).pipe(Effect.provideService(Store, d.store))

/** Whether someone works in a project: a person who is in it; an agent, from a chat of it. */
export const worksIn = (d: Deps, who: Principal, projectId: string) =>
  Effect.gen(function* () {
    if (who.type === "agent") return who.chatId !== null && (yield* d.store.chatAccess(who.chatId))?.projectId === projectId
    return (yield* viewerScope({ id: who.id, role: who.role })).project(projectId)
  }).pipe(Effect.provideService(Store, d.store))

const agentFacts = (d: Deps, row: Row, who: Extract<Principal, { type: "agent" }>) =>
  Effect.gen(function* () {
    const inChat = row.chatId !== null && who.chatId === row.chatId
    const made = row.ownerType === "agent" && row.ownerId === who.id
    // By project only when agents have a level at all: "agents: none" hides the artifact from the others.
    let byProject = false
    if (!inChat && !made && row.projectId !== null && row.agentsLevel !== "none" && who.chatId !== null) byProject = (yield* d.store.chatAccess(who.chatId))?.projectId === row.projectId
    return { inChat, agentReaches: inChat || made || byProject }
  })

const factsOf = (d: Deps, row: Row, who: Principal) => (who.type === "agent" ? agentFacts(d, row, who) : Effect.map(readsChat(d, who, row.chatId), (inChat) => ({ inChat, agentReaches: false })))

const ownLevel = (d: Deps, row: Row & AccessRow, shares: ReadonlyArray<ShareEntry>, who: Principal): Effect.Effect<AccessLevel> =>
  Effect.map(factsOf(d, row, who), (facts) => levelOf(row, shares, who, facts))

/**
 * What the folder an artifact is filed in (and that folder's ancestors) gives, on top of the artifact's own sharing. Folder access
 * never includes the admin rule. An agent only gets it where it already reaches the artifact (its chat, its project, or it made it):
 * a folder's sharing widens for people, like an artifact's rows.
 */
const folderInherited = (d: Deps, row: Row, who: Principal): Effect.Effect<AccessLevel> =>
  Effect.gen(function* () {
    if (row.folderId === null) return "none"
    const [all, shares] = yield* Effect.all([d.store.allFolders(), d.store.allFolderShares()])
    const level = folderLevel({ all, shares }, row.folderId, who, false)
    if (level === "none" || who.type === "person") return level
    return (yield* factsOf(d, row, who)).agentReaches ? level : "none"
  })

/**
 * The level a principal has on a row. THE one place of inheritance. Two sources widen the row's own level: (1) an artifact owned by
 * a document (`parentId`, an inline data table) is at least as open as its document, so whoever edits the document edits the table
 * (one hop: a document is never owned); (2) the folder it is filed in, and that folder's ancestors (spec 044, "Folders"). The row's
 * own sharing can only widen what it inherits: the result is the highest of them.
 */
export const levelFor = (d: Deps, row: Row & AccessRow, shares: ReadonlyArray<ShareEntry>, who: Principal): Effect.Effect<AccessLevel> =>
  Effect.gen(function* () {
    const own = maxLevel(yield* ownLevel(d, row, shares, who), yield* folderInherited(d, row, who))
    if (row.parentId === null) return own
    const parent = yield* d.store.artifact(row.parentId)
    if (!parent) return own
    const rows = yield* d.store.artifactShares(parent.id)
    return maxLevel(own, yield* levelFor(d, parent, rows.map((r) => ({ subject: r.subject, subjectId: r.subjectId, level: r.level })), who))
  })
