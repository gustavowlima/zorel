// The comments section of the store (specs/044-artifacts/comments.md): threads, their comments and the mention/reply rows
// that are the inbox. No access decision is made here; CommentService does that. Merged into the repository by db.ts.
import { and, asc, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm"
import { Effect } from "effect"
import type { Core } from "../../repo/core"
import { artifactComments, artifactThreads, commentMentions } from "../../schema"

export type ThreadRow = typeof artifactThreads.$inferSelect
export type CommentRow = typeof artifactComments.$inferSelect
export type MentionRow = typeof commentMentions.$inferSelect
export type NewMention = Pick<MentionRow, "subject" | "subjectId" | "kind">
type Who = { readonly subject: "person" | "agent"; readonly subjectId: string }

export interface ThreadQuery { readonly status?: ThreadRow["status"] | undefined; readonly since?: number | undefined; readonly limit: number }

export const commentsRepo = ({ db, first }: Core) => {
  const mentionRows = (comment: CommentRow, mentions: ReadonlyArray<NewMention>) =>
    mentions.map((m) => ({ commentId: comment.id, subject: m.subject, subjectId: m.subjectId, kind: m.kind, artifactId: comment.artifactId, threadId: comment.threadId, createdAt: comment.createdAt }))
  // One change of a thread: +1 on its counter, and the moment it last moved.
  const touch = (at: number) => ({ rev: sql`${artifactThreads.rev} + 1`, lastAt: at })

  return {
    commentThread: (id: string) => Effect.orDie(db.select().from(artifactThreads).where(eq(artifactThreads.id, id)).pipe(Effect.map(first))),
    // Newest activity first. `since`: changed after that moment (its last activity, a resolve included).
    commentThreadsOf: (artifactId: string, q: ThreadQuery) =>
      Effect.orDie(
        db
          .select()
          .from(artifactThreads)
          .where(and(eq(artifactThreads.artifactId, artifactId), q.status ? eq(artifactThreads.status, q.status) : undefined, q.since !== undefined ? gt(artifactThreads.lastAt, q.since) : undefined))
          .orderBy(desc(artifactThreads.lastAt), sql`rowid desc`)
          .limit(q.limit)
      ),
    commentsOfThreads: (threadIds: ReadonlyArray<string>) =>
      threadIds.length ? Effect.orDie(db.select().from(artifactComments).where(inArray(artifactComments.threadId, [...threadIds])).orderBy(asc(artifactComments.createdAt), sql`rowid asc`)) : Effect.succeed([] as CommentRow[]),
    mentionsOfComments: (commentIds: ReadonlyArray<string>) =>
      commentIds.length ? Effect.orDie(db.select().from(commentMentions).where(and(inArray(commentMentions.commentId, [...commentIds]), eq(commentMentions.kind, "mention")))) : Effect.succeed([] as MentionRow[]),
    commentRow: (id: string) => Effect.orDie(db.select().from(artifactComments).where(eq(artifactComments.id, id)).pipe(Effect.map(first))),

    // A new thread and its first comment land together: a thread with no comment never shows.
    insertCommentThread: (thread: typeof artifactThreads.$inferInsert, comment: CommentRow, mentions: ReadonlyArray<NewMention>) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.insert(artifactThreads).values(thread)
            yield* tx.insert(artifactComments).values(comment)
            if (mentions.length) yield* tx.insert(commentMentions).values(mentionRows(comment, mentions))
          })
        )
      ),
    // A reply: the comment, the thread's new state (a reply after a resolve reopens it) and the rows to tell, together.
    insertComment: (comment: CommentRow, status: ThreadRow["status"], mentions: ReadonlyArray<NewMention>) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.insert(artifactComments).values(comment)
            const reopened = status === "open" ? { status, resolvedByType: null, resolvedById: null, resolvedAt: null } : {}
            yield* tx.update(artifactThreads).set({ ...reopened, ...touch(comment.createdAt) }).where(eq(artifactThreads.id, comment.threadId))
            if (mentions.length) yield* tx.insert(commentMentions).values(mentionRows(comment, mentions)).onConflictDoNothing()
          })
        )
      ),
    // An edit: the body, and the mention rows that stay, go or arrive (a person who already read one keeps it read).
    editComment: (comment: CommentRow, body: string, at: number, mentions: ReadonlyArray<NewMention>) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.update(artifactComments).set({ body, editedAt: at }).where(eq(artifactComments.id, comment.id))
            const had = yield* tx.select().from(commentMentions).where(and(eq(commentMentions.commentId, comment.id), eq(commentMentions.kind, "mention")))
            const wanted = new Set(mentions.map((m) => `${m.subject}:${m.subjectId}`))
            for (const row of had) if (!wanted.has(`${row.subject}:${row.subjectId}`)) yield* tx.delete(commentMentions).where(and(eq(commentMentions.commentId, comment.id), eq(commentMentions.subject, row.subject), eq(commentMentions.subjectId, row.subjectId)))
            if (mentions.length) yield* tx.insert(commentMentions).values(mentionRows(comment, mentions)).onConflictDoNothing()
            yield* tx.update(artifactThreads).set({ rev: sql`${artifactThreads.rev} + 1` }).where(eq(artifactThreads.id, comment.threadId))
          })
        )
      ),
    // Deleting the last comment deletes the thread. Answers whether the thread is gone.
    deleteComment: (comment: CommentRow) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.delete(artifactComments).where(eq(artifactComments.id, comment.id))
            const left = yield* tx.select({ id: artifactComments.id }).from(artifactComments).where(eq(artifactComments.threadId, comment.threadId)).limit(1)
            if (left.length) {
              yield* tx.update(artifactThreads).set({ rev: sql`${artifactThreads.rev} + 1` }).where(eq(artifactThreads.id, comment.threadId))
              return false
            }
            yield* tx.delete(artifactThreads).where(eq(artifactThreads.id, comment.threadId))
            return true
          })
        )
      ),
    /** A whole conversation: its comments (their mentions go with them) and the thread. */
    deleteThread: (id: string) =>
      Effect.orDie(db.transaction((tx) => Effect.andThen(tx.delete(artifactComments).where(eq(artifactComments.threadId, id)), tx.delete(artifactThreads).where(eq(artifactThreads.id, id))))),
    setThreadState: (id: string, set: Partial<Pick<ThreadRow, "status" | "resolvedByType" | "resolvedById" | "resolvedAt" | "orphanedAt" | "anchor" | "anchorKey">>, at: number) =>
      Effect.orDie(db.update(artifactThreads).set({ ...set, ...touch(at) }).where(eq(artifactThreads.id, id)).pipe(Effect.asVoid)),
    // The people and agents who wrote in a thread (to tell them of a reply).
    commentAuthorsOf: (threadId: string) =>
      Effect.orDie(db.selectDistinct({ authorType: artifactComments.authorType, authorId: artifactComments.authorId }).from(artifactComments).where(eq(artifactComments.threadId, threadId))),

    // The inbox of one person or agent: the newest first, with the comment for its snippet and author.
    commentInboxOf: (who: Who, limit: number) =>
      Effect.orDie(
        db
          .select({ m: commentMentions, c: artifactComments })
          .from(commentMentions)
          .innerJoin(artifactComments, eq(artifactComments.id, commentMentions.commentId))
          .where(and(eq(commentMentions.subject, who.subject), eq(commentMentions.subjectId, who.subjectId)))
          .orderBy(desc(commentMentions.createdAt), desc(commentMentions.commentId))
          .limit(limit)
      ),
    markCommentsRead: (who: Who, commentIds: ReadonlyArray<string> | undefined, at: number) =>
      Effect.orDie(
        db
          .update(commentMentions)
          .set({ readAt: at })
          .where(and(eq(commentMentions.subject, who.subject), eq(commentMentions.subjectId, who.subjectId), isNull(commentMentions.readAt), commentIds ? inArray(commentMentions.commentId, [...commentIds]) : undefined))
          .pipe(Effect.asVoid)
      )
  }
}
