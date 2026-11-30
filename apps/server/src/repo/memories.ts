import { type Attachment, type Memory } from "@zorel/contracts"
import { and, desc, eq, inArray, ne, or, sql } from "drizzle-orm"
import { LOCAL_ACTOR } from "../access.ts"
import { Effect } from "effect"
import { agents, attachments, memories } from "../schema.ts"
import { now, toMemory, seenBy, heard, type AttachmentRow } from "./shared.ts"
import type { Core } from "./core.ts"

export const memoriesRepo = ({ db, first, chat, memory, agent, addMemory }: Core) => ({
  // ---------- attachments ----------
  addAttachment: (input: Omit<AttachmentRow, "id" | "messageId" | "createdAt"> & { id: string }) =>
    Effect.gen(function* () {
      yield* db.insert(attachments).values({ ...input, messageId: null, createdAt: now() })
      return { id: input.id, name: input.name, mime: input.mime, size: input.size } satisfies Attachment
    }).pipe(Effect.orDie),
  attachment: (id: string) => Effect.orDie(db.select().from(attachments).where(eq(attachments.id, id)).pipe(Effect.map(first))),

  // ---------- memories and skills ----------
  // All, including forgotten ones (the UI offers restore): pending, active, forgotten.
  // owner: only that person's personal memories (user scope) come with the rest; every one when absent (consolidation).
  memories: (owner?: string) =>
    Effect.orDie(
      db
        .select()
        .from(memories)
        .where(owner === undefined ? undefined : or(ne(memories.scope, "user"), eq(memories.owner, owner)))
        .orderBy(sql`${memories.state} = 'forgotten'`, sql`${memories.state} = 'active'`, desc(memories.confirmedAt))
        .pipe(Effect.map((r) => r.map(toMemory)))
    ),
  // What the person asked to forget, so consolidation doesn't propose it again (not even paraphrased).
  forgottenMemories: (scopes: ReadonlyArray<string>, limit = 50, owner = LOCAL_ACTOR.id) =>
    Effect.orDie(
      db
        .select()
        .from(memories)
        .where(and(eq(memories.state, "forgotten"), heard(scopes, owner)))
        .orderBy(desc(memories.confirmedAt))
        .limit(limit)
        .pipe(Effect.map((r) => r.map(toMemory)))
    ),
  memory,
  // forAgent: the agent reading skills (the ones restricted to other agents stay out); undefined: no filter.
  activeMemories: (scopes: ReadonlyArray<string>, kind: Memory["kind"] = "fact", owner = LOCAL_ACTOR.id, forAgent?: string | null) =>
    Effect.orDie(
      db
        .select()
        .from(memories)
        .where(and(eq(memories.state, "active"), eq(memories.kind, kind), heard(scopes, owner), forAgent === undefined ? undefined : seenBy(forAgent)))
        .orderBy(desc(memories.confirmedAt))
        .pipe(Effect.map((r) => r.map(toMemory)))
    ),
  // Already exists (same normalized text in scope): returns undefined and doesn't duplicate or revive a forgotten one.
  // owner: the Actor who created it (or the chat owner, in consolidation). About the person (user scope): only the owner hears.
  // keywords: other words for the same idea, indexed for search only.
  addMemory,
  // Still true (consolidation saw it again): ranks first for the prompt's budget.
  confirmMemories: (ids: ReadonlyArray<string>) =>
    ids.length ? Effect.orDie(db.update(memories).set({ confirmedAt: now() }).where(and(inArray(memories.id, [...ids]), eq(memories.state, "active"))).pipe(Effect.asVoid)) : Effect.void
})
