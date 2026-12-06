// The access facts of one artifact for one principal, and the level they give (access.ts). The only module that asks
// the store who reads a chat or which project an agent works in.
import type { AccessLevel } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { Store } from "../db.ts"
import { viewerScope } from "../visibility.ts"
import { type AccessRow, levelOf, type ShareEntry } from "./access.ts"
import type { Deps } from "./deps.ts"
import type { ArtifactRow } from "./repo.ts"
import type { Principal } from "./service.ts"

type Row = Pick<ArtifactRow, "ownerType" | "ownerId" | "source" | "workspaceLevel" | "agentsLevel" | "chatId" | "projectId">

/** Whether a person reads this chat (visibility.ts), by id. */
export const readsChat = (d: Deps, who: Extract<Principal, { type: "person" }>, chatId: string | null) =>
  Effect.gen(function* () {
    if (chatId === null) return false
    const access = yield* d.store.chatAccess(chatId)
    if (!access) return false
    return (yield* viewerScope({ id: who.id, role: who.role })).chat(access)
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

export const levelFor = (d: Deps, row: Row & AccessRow, shares: ReadonlyArray<ShareEntry>, who: Principal): Effect.Effect<AccessLevel> =>
  Effect.gen(function* () {
    const facts = who.type === "agent" ? yield* agentFacts(d, row, who) : { inChat: yield* readsChat(d, who, row.chatId), agentReaches: false }
    return levelOf(row, shares, who, facts)
  })
