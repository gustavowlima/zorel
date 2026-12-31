// The agent tools' door to the live rooms (spec 045 + 044 plan 3.4): docs, sheets and boards each have a small port
// (`DocsPort`, `SheetHost`, `BoardAccess`) and this file backs all three with the one `Rooms` instance. Access is the
// room's: `agent` needs edit (`writable`), `reader` needs view. A turn holds one session per artifact (presence, the two
// version cuts with the turn's run id) and `finishTurn` ends them when the turn closes (turn-tools/open.ts).
import { MAX_PAGE } from "@zorel/contracts/page"
import { Deferred, Effect, Exit, Option } from "effect"
import type * as Y from "yjs"
import { bytesOf } from "../artifacts/blob-store/blob-store"
import { docVersion } from "../artifacts/kinds/board"
import { KIND_ADAPTERS } from "../artifacts/kinds/index"
import type { CommentServiceShape } from "../artifacts/comments/service"
import type { ArtifactReaderShape, ArtifactWriterShape, Principal } from "../artifacts/service"
import type { ArtifactsPort } from "../turn-tools/artifacts"
import type { CommentsPort } from "../turn-tools/comments"
import type { BoardAccess, RefsPort } from "../turn-tools/boards"
import type { ArtifactPorts, TurnToolCtx } from "../turn-tools/context"
import type { DocsPort } from "../turn-tools/docs"
import type { SheetHost } from "../turn-tools/sheets"
import { ToolRefusal } from "../turn-tools/tool-effects"
import type { AgentSession, LiveDenied, LiveIo, Rooms } from "./rooms"

/** Who acts: the agent working in this chat; a turn with no agent acts as the person who asked, at a member's reach (a program they connected, at their own). */
export const principalOf = (ctx: Pick<TurnToolCtx, "agent" | "chat" | "person" | "role">): Principal =>
  ctx.agent ? { type: "agent", id: ctx.agent.id, chatId: ctx.chat.id } : { type: "person", id: ctx.person, role: ctx.role ?? "member" }

const NOT_FOUND = "That artifact was not found, or you may not open it."
const VIEW_ONLY = "That artifact is view-only for you: you cannot change it."

type Hold<A> = Deferred.Deferred<A, LiveDenied | LiveIo>
interface Held {
  writer?: Hold<AgentSession>
  reader?: Hold<{ readonly doc: Y.Doc; readonly release: Effect.Effect<void> }>
}

/** The person who asked, at a member's reach: what making and sharing an artifact for them runs as. */
const asker = (ctx: Pick<TurnToolCtx, "person">): Principal => ({ type: "person", id: ctx.person, role: "member" })
const TROUBLE: Readonly<Record<string, string>> = {
  "artifact.not_found": NOT_FOUND,
  "artifact.view_only": VIEW_ONLY,
  "artifact.sharing_forbidden": "Only the person who made this artifact (or an admin) can change who sees it.",
  "artifact.access_invalid": "That sharing is not valid (a person or an agent that does not exist, or a repeated row)."
}
/** A typed artifact error as the words an agent reads. */
const said = (e: { readonly _tag: string }) => new ToolRefusal({ message: TROUBLE[e._tag] ?? "That did not work." })
const refuse = <A, E extends { readonly _tag: string }>(work: Effect.Effect<A, E>) => Effect.mapError(work, said)

/** The general artifact tools over the services (access is theirs). `readOutline` opens the live room for a read. */
function artifactsPort(api: { reader: ArtifactReaderShape; writer: ArtifactWriterShape }, readOutline: (ctx: TurnToolCtx, id: string) => Effect.Effect<{ doc: Y.Doc }, ToolRefusal>): ArtifactsPort {
  return {
    list: (ctx, f) => api.reader.list(principalOf(ctx), { ...f, limit: 50 }),
    read: (ctx, id) =>
      Effect.gen(function* () {
        const meta = yield* refuse(api.reader.get(principalOf(ctx), id))
        if (meta.kind === "html") {
          const file = yield* refuse(api.reader.open(principalOf(ctx), id))
          if (file.size > MAX_PAGE) return { meta, version: meta.currentVersion, text: "(this page is too large to read here)" }
          const bytes = yield* file.body().pipe(Effect.flatMap(bytesOf), Effect.catchTag("BlobIo", Effect.die), refuse)
          return { meta, version: meta.currentVersion, text: new TextDecoder().decode(bytes) }
        }
        if (meta.source !== "own" || !(meta.kind in KIND_ADAPTERS)) return { meta, version: meta.currentVersion, text: "(no outline for this kind: open it with its own viewer)" }
        const opened = yield* readOutline(ctx, id)
        const kind = meta.kind as keyof typeof KIND_ADAPTERS
        return { meta, version: docVersion(opened.doc), text: KIND_ADAPTERS[kind].outline(opened.doc, {}) }
      }),
    create: (ctx, input) => refuse(api.writer.create(asker(ctx), { ...input, chatId: ctx.chat.id, ...(ctx.chat.projectId && { projectId: ctx.chat.projectId }) })),
    page: (ctx, { id, title, html }) =>
      Effect.gen(function* () {
        const file = { contentType: "text/html", bytes: new TextEncoder().encode(html) }
        if (!id) return yield* refuse(api.writer.upload(asker(ctx), { name: `${title}.html`, title, contentType: file.contentType, body: file.bytes, chatId: ctx.chat.id, ...(ctx.chat.projectId && { projectId: ctx.chat.projectId }) }))
        const who = principalOf(ctx)
        const meta = yield* refuse(api.reader.get(who, id))
        if (meta.kind !== "html") return yield* new ToolRefusal({ message: `"${meta.title}" is a ${meta.kind}, not a page: change it with its own tool.` })
        yield* refuse(api.writer.writeVersion(who, id, { ...file, author: { type: who.type, id: who.id, runId: ctx.row.id } }))
        return meta
      }),
    share: (ctx, id) => refuse(api.reader.share(asker(ctx), id)),
    setShare: (ctx, id, share) => refuse(api.writer.setShare(asker(ctx), id, share))
  }
}

export const commentsPort = (service: CommentServiceShape): CommentsPort => ({
  list: (ctx, id, f) => service.list(principalOf(ctx), id, f),
  start: (ctx, id, input) => service.startThread(principalOf(ctx), id, input),
  reply: (ctx, id, thread, body) => service.reply(principalOf(ctx), id, thread, body),
  setStatus: (ctx, id, thread, status) => service.setStatus(principalOf(ctx), id, thread, status)
})

export function agentTools(rooms: Rooms, api?: { reader: ArtifactReaderShape; writer: ArtifactWriterShape; refs?: RefsPort; comments?: CommentServiceShape }): ArtifactPorts & { docs: DocsPort; sheets: SheetHost; boards: BoardAccess } {
  const turns = new Map<string, Map<string, Held>>() // turn id -> artifact id -> what the turn holds
  const heldOf = (ctx: TurnToolCtx, artifactId: string) => {
    const mine = turns.get(ctx.row.id) ?? new Map<string, Held>()
    turns.set(ctx.row.id, mine)
    const held = mine.get(artifactId) ?? {}
    mine.set(artifactId, held)
    return held
  }
  /** One hold per turn and artifact: concurrent calls share the one being made, and the first to finish settles it for all. */
  const once = <A>(slot: Hold<A> | undefined, set: (hold: Hold<A>) => void, make: Effect.Effect<A, LiveDenied | LiveIo>) =>
    Effect.suspend(() => {
      if (slot) return Deferred.await(slot)
      const hold = Deferred.makeUnsafe<A, LiveDenied | LiveIo>()
      set(hold)
      return make.pipe(Effect.onExit((exit) => Deferred.done(hold, exit)))
    })
  const writing = (ctx: TurnToolCtx, id: string) => {
    const held = heldOf(ctx, id)
    return once(held.writer, (h) => {
      held.writer = h
    }, rooms.agent(principalOf(ctx), id, ctx.row.id))
  }
  const reading = (ctx: TurnToolCtx, id: string) => {
    const held = heldOf(ctx, id)
    return once(held.reader, (h) => {
      held.reader = h
    }, rooms.reader(principalOf(ctx), id))
  }
  const refusalFor = (ctx: TurnToolCtx, id: string, mode: "read" | "write") =>
    mode === "write" ? Effect.map(rooms.canJoin(principalOf(ctx), id), (canLook) => new ToolRefusal({ message: canLook ? VIEW_ONLY : NOT_FOUND })) : Effect.succeed(new ToolRefusal({ message: NOT_FOUND }))
  /** The room for a read or a write, or the reason in words. A failed hold is forgotten so a later call asks again. */
  const open = (ctx: TurnToolCtx, id: string, mode: "read" | "write"): Effect.Effect<{ doc: Y.Doc; session?: AgentSession }, ToolRefusal> =>
    Effect.gen(function* () {
      if (mode === "write") {
        const session = yield* writing(ctx, id)
        return { doc: session.doc, session }
      }
      // Editing already holds the room; otherwise a read-only hold is enough.
      const writer = turns.get(ctx.row.id)?.get(id)?.writer
      if (writer) return { doc: (yield* Deferred.await(writer)).doc }
      return { doc: (yield* reading(ctx, id)).doc }
    }).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          const held = turns.get(ctx.row.id)?.get(id)
          if (held) delete held[mode === "write" ? "writer" : "reader"] // only the failed hold: a read may already be held
        })
      ),
      // Denied for edit but allowed to look: say view-only instead of not found.
      Effect.catchTag("LiveDenied", () => Effect.flatMap(refusalFor(ctx, id, mode), (refusal) => Effect.fail(refusal))),
      Effect.catchTag("LiveIo", Effect.die) // a store or adapter fault is not an answer for the agent: it is a defect
    )

  const docs: DocsPort = {
    open: (ctx, id, mode) => Effect.map(open(ctx, id, mode), (got) => ({ doc: got.doc, version: docVersion(got.doc) })),
    presence: (ctx, id, working) =>
      Effect.gen(function* () {
        const writer = turns.get(ctx.row.id)?.get(id)?.writer
        const session = writer ? Option.getOrUndefined(yield* Effect.option(Deferred.await(writer))) : undefined
        if (!session) return
        if (working) session.present(working.target, working.action)
        else session.clear()
      }),
    author: (ctx) => ({ type: "agent", id: ctx.agent?.id ?? ctx.person, runId: ctx.row.id })
  }
  const sheets: SheetHost = {
    open: (ctx, id, mode) =>
      Effect.map(open(ctx, id, mode), ({ doc, session }) => ({ doc, working: (target, action) => (target === "" && action === "" ? session?.clear() : session?.present(target, action)) }))
  }
  const boards: BoardAccess = {
    open: (ctx, id, write) =>
      Effect.gen(function* () {
        const { doc, session } = yield* open(ctx, id, write ? "write" : "read")
        yield* Effect.addFinalizer(() => Effect.sync(() => session?.clear())) // the agent is not "working" once the tool call is over
        return { doc, ...(session && { present: (target: string, action: string) => session.present(target, action) }) }
      }),
    ...(api && { thumb: (ctx, id, width) => api.reader.thumb(principalOf(ctx), id, width).pipe(Effect.catch(() => Effect.succeed(undefined))) })
  }

  // Comments: the agent comments as itself, through the service (it decides the level and the refusals).
  const comments: CommentsPort | undefined = api?.comments && commentsPort(api.comments)
  const artifacts = api && artifactsPort(api, (ctx, id) => Effect.map(open(ctx, id, "read"), ({ doc }) => ({ doc })))

  // A hold that never came to be (its call stopped with the turn) has nothing to let go, and must not keep the others from it.
  const letGo = <A>(hold: Hold<A> | undefined, end: (held: A) => Effect.Effect<unknown>) =>
    hold ? Effect.flatMap(Effect.exit(Deferred.await(hold)), (made) => (Exit.isSuccess(made) ? end(made.value) : Effect.void)).pipe(Effect.catchCause((cause) => Effect.logWarning("live: could not end a turn's hold", cause))) : Effect.void

  /** The turn is over: clear the agent's presence, cut the end version and let the rooms go. */
  const finishTurn = (turnId: string) =>
    Effect.gen(function* () {
      const mine = turns.get(turnId)
      turns.delete(turnId)
      for (const held of mine?.values() ?? []) {
        yield* letGo(held.writer, (session) => session.finish)
        yield* letGo(held.reader, (read) => read.release)
      }
    })

  return {
    docs,
    sheets,
    boards,
    ...(artifacts && { artifacts }),
    ...(api?.refs && { refs: api.refs }),
    ...(comments && { comments }),
    finishTurn
  }
}
