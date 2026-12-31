// Who sees what on a team server (spec 014, FR-006/FR-015): a chat outside a project only its owner (an owner or admin
// doesn't read other people's private chats); a project, its chats, files and agents, its members, and owners and
// admins every project. Locally the one owner ("local") sees everything: chats are theirs, projects open.
import { Effect } from "effect"
import { type Ref, type RefKind, Store } from "#server/db"
import { decodeSegment } from "@zorel/contracts/capabilities"
import { LOCAL_ACTOR } from "./access"

export interface Viewer {
  readonly id: string
  readonly role: "owner" | "admin" | "member"
}
type ChatRef = {
  readonly projectId: string | null
  readonly ownerId: string | null
  readonly visibility: "private" | "shared"
  readonly people: ReadonlyArray<{ readonly personId: string; readonly role: "owner" | "member" }>
}
type Person = ChatRef["people"][number]

// Spec 030: what one person may do in a channel. The one place these rules live: handlers and runtime ask here.
export const channelPolicy = (c: ChatRef, me: string) => {
  const shared = c.visibility === "shared"
  const isOwner = c.ownerId === me || c.people.some((p) => p.personId === me && p.role === "owner")
  return {
    // A shared channel is seen by its people, in a project or not; a private one by its creator.
    sees: shared ? c.people.some((p) => p.personId === me) : c.ownerId === me,
    isOwner,
    // D7: in a shared channel only its owners join or discard a worktree; the others see it.
    mayManageWorktrees: !shared || isOwner,
    // D5: outside a shared channel, whoever sees the chat; in one, the person whose turn asked, or the channel's owners
    // for a turn no person started (a routine).
    mayDecide: (turnPersonId: string | null | undefined) => !shared || (turnPersonId ? turnPersonId === me : isOwner),
    // An owner sets the whole list; a member may only leave (the current list minus themself, nothing else changed).
    mayEditPeople: (next: ReadonlyArray<Person>) => isOwner || leavesOnly(c.people, me, next)
  }
}
const leavesOnly = (people: ReadonlyArray<Person>, me: string, next: ReadonlyArray<Person>) => {
  const key = (p: Person) => `${p.personId}:${p.role}`
  const rest = new Set(people.filter((p) => p.personId !== me).map(key))
  return people.some((p) => p.personId === me) && next.length === rest.size && next.every((p) => rest.has(key(p)))
}

// Whose connector accounts and phone a chat speaks for (spec 030): its owner; the local person for a chat made before
// people existed.
export const accountOwner = (store: Pick<Repository, "chatAccess">, chatId: string) => Effect.map(store.chatAccess(chatId), (c) => c?.ownerId ?? LOCAL_ACTOR.id)
// A routine speaks for its creator, also while it runs in a chat of someone else (routine-runs.ts forRun).
export const routineOwner = (store: Pick<Repository, "chatAccess">, r: { readonly chatId: string; readonly ownChatId?: string }) => accountOwner(store, r.ownChatId ?? r.chatId)
/** Who a run's turns speak for: its creator in a chat picked for it; null in its own (that chat's owner, and any of its owners decides). */
export const runPerson = (store: Pick<Repository, "chatAccess">, r: { readonly chatId: string; readonly ownChatId?: string }) =>
  (r.ownChatId ?? r.chatId) === r.chatId ? Effect.succeed(null) : routineOwner(store, r)

const seesProject = (v: Viewer, projectId: string, mine: ReadonlySet<string>) => v.role !== "member" || mine.has(projectId)
// A chat made before people existed (no owner, never shared) belongs to the owners; such a chat in a project stays the
// project's. Any other: channelPolicy.
const seesChat = (v: Viewer, c: ChatRef, mine: ReadonlySet<string>) => {
  if (c.ownerId === null && c.visibility !== "shared") return c.projectId ? seesProject(v, c.projectId, mine) : v.role === "owner"
  // A private chat in a project works in its folder: it closes to someone no longer in the project, its creator too.
  const inProject = c.visibility === "shared" || c.projectId === null || seesProject(v, c.projectId, mine)
  return inProject && channelPolicy(c, v.id).sees
}

// The open card a person may decide (spec 030): in a chat they see, and in a shared channel only the person whose turn
// asked (a routine's: the channel's owners). Every way to decide asks here. Undefined: to them it doesn't exist.
export const decidable = (v: Viewer, approvalId: string) =>
  Effect.gen(function* () {
    const store = yield* Store
    const card = (yield* store.openApprovals()).find((x) => x.id === approvalId)
    const chat = card && (yield* store.chatAccess(card.chatId))
    if (!card || !chat || !(yield* viewerScope(v)).chat(chat)) return undefined
    return channelPolicy(chat, v.id).mayDecide(card.personId) ? card : undefined
  })

// The projects a person belongs to, and a checker bound to them.
export const viewerScope = (v: Viewer) =>
  Effect.gen(function* () {
    const store = yield* Store
    const mine = new Set(v.role === "member" ? yield* store.projectsOf(v.id) : [])
    return { chat: (c: ChatRef) => seesChat(v, c, mine), project: (id: string) => seesProject(v, id, mine) }
  })

/** Whether they see one chat, outside a request (a routine's result on its way to Telegram). */
export const seesChatId = (v: Viewer, chatId: string) =>
  Effect.gen(function* () {
    const c = yield* (yield* Store).chatAccess(chatId)
    return !!c && (yield* viewerScope(v)).chat(c)
  })

// What a request names (a chat or a project, in its path or its query), so the guard checks it before any handler runs.
// Routes named by another kind of id: the guard looks up what it belongs to (Store.refOf).
const REF_KINDS: ReadonlyArray<RefKind> = ["turns", "approvals", "routines", "memories", "pages", "agents", "tasks"]
// `path` is the canonical one (capabilities.ts canonicalPath): ids keep their case, the words around them match any case,
// as the router does.
export function namedIn(path: string, query: URLSearchParams): { chat?: string; project?: string; attachment?: string; ref?: { kind: RefKind; id: string } } {
  const ref = /^\/api\/([a-z]+)\/([^/]+)/i.exec(path)
  const kind = ref?.[1]?.toLowerCase() as RefKind | undefined
  if (ref && kind && REF_KINDS.includes(kind) && !RESERVED.has(ref[2]!.toLowerCase())) return { ref: { kind, id: decodeSegment(ref[2]!) } }
  const chat = /^\/api\/chats\/([^/]+)/i.exec(path)?.[1]
  if (chat && chat.toLowerCase() !== "order") return { chat: decodeSegment(chat) }
  const project = /^\/api\/projects\/([^/]+)/i.exec(path)?.[1]
  if (project && project.toLowerCase() !== "order") return { project: decodeSegment(project), ...(query.get("chatId") && { chat: query.get("chatId")! }) }
  const attachment = /^\/api\/attachments\/([^/]+)/i.exec(path)?.[1]
  if (attachment) return { attachment: decodeSegment(attachment) }
  if (["/api/browser", "/api/browser/picture", "/api/terminals"].includes(path.toLowerCase())) return query.get("chat") ? { chat: query.get("chat")! } : {}
  return {}
}

const RESERVED = new Set(["order", "draft", "map", "test-trigger"]) // words in those paths that aren't ids

// Whether the viewer may reach what the request names: unknown ids pass (the handler answers "not found" itself).
export const mayReach = (v: Viewer, path: string, query: URLSearchParams) =>
  Effect.gen(function* () {
    const named = namedIn(path, query)
    if (!named.chat && !named.project && !named.attachment && !named.ref) return true
    const store = yield* Store
    const scope = yield* viewerScope(v)
    if (named.ref) {
      const r = yield* store.refOf(named.ref.kind, named.ref.id)
      if (!r) return true
      if (!(yield* reachesRef(v, r, scope.project))) return false
      if (!r.chatId) return true
      const c = yield* store.chatAccess(r.chatId)
      return !c || scope.chat(c)
    }
    if (named.project && !scope.project(named.project)) return false
    const chatId = named.chat ?? (named.attachment ? (yield* store.attachment(named.attachment))?.chatId : undefined)
    if (!chatId) return true
    const c = yield* store.chatAccess(chatId)
    return !c || scope.chat(c)
  })

// A memory, page or agent: by its scope. A person's own facts ("user") are theirs alone; a project's, the project's
// people; an agent's, everyone's (agents belong to the workspace, spec 041).
const reachesRef = (v: Viewer, r: Ref, project: (id: string) => boolean) =>
  Effect.sync(() => {
    if (r.projectId) return project(r.projectId)
    if (r.scope === "user") return r.owner === undefined || r.owner === v.id
    if (r.scope?.startsWith("project:")) return project(r.scope.slice(8))
    return true
  })

// The chats whose words may be recalled into this one: those every reader of it reads too. Undefined locally (one person,
// all chats theirs). A chat with no owner (made before people existed) belongs to its project's people: only its own kind.
const recallable = (store: Pick<Repository, "chatAccess" | "chatAccessAll">, chatId: string, owner: string) =>
  Effect.gen(function* () {
    if (owner === LOCAL_ACTOR.id) return undefined
    const here = yield* store.chatAccess(chatId)
    const readers = here?.visibility === "shared" ? here.people.map((p) => p.personId) : [owner]
    const open = (c: ChatRef) => (c.ownerId === null && c.visibility !== "shared" ? c.projectId !== null && here?.visibility !== "shared" : readers.every((id) => channelPolicy(c, id).sees))
    return (yield* store.chatAccessAll()).filter(open).map((c) => c.id)
  })

// The store as one person's turn sees it (spec 014): every read of memories hears only that person's personal facts
// (the user scope), what it keeps is theirs, and what was said elsewhere comes only from chats that everyone who reads
// this one may read. Everything else is the store itself. Locally the person is "local".
export const ownedStore = <S extends OwnedMemories>(store: S, owner: string): S => ({
  ...store,
  memories: () => store.memories(owner),
  activeMemories: (scopes, kind, _o, forAgent) => store.activeMemories(scopes, kind, owner, forAgent),
  forgottenMemories: (scopes, limit) => store.forgottenMemories(scopes, limit, owner),
  factsAbout: (ids, scopes) => store.factsAbout(ids, scopes, owner),
  recallMessages: (projectId, query, exclude, limit) => Effect.flatMap(recallable(store, exclude.chatId, owner), (ids) => store.recallMessages(projectId, query, exclude, limit, ids)),
  searchMemories: (scopes, query, exclude, limit, kind, _o, forAgent) => store.searchMemories(scopes, query, exclude, limit, kind, owner, forAgent),
  addMemory: (input) => store.addMemory({ ...input, owner }),
  keep: (input, by) => store.keep({ ...input, owner }, by)
})
import type { Repository } from "#server/db"
type OwnedMemories = Pick<Repository, "memories" | "activeMemories" | "forgottenMemories" | "factsAbout" | "searchMemories" | "addMemory" | "keep" | "recallMessages" | "chatAccess" | "chatAccessAll">
