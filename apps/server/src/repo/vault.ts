import { and, asc, desc, eq, inArray, lte } from "drizzle-orm"
import { Effect } from "effect"
import { auditEvents, chats, messages, vaultItems } from "../schema.ts"
import { now } from "./shared.ts"
import type { Core } from "./core.ts"

export type VaultRow = typeof vaultItems.$inferSelect
type VaultFields = Pick<VaultRow, "name" | "origin" | "username" | "agentIds" | "unattended">

export const vaultRepo = ({ db, first }: Core) => {
  // Whether the person themself is behind what happens in a chat at `at`: the last words said to it are theirs. A task's
  // chat starts with the agent's words, so there it is asked of the chat the task came from. Words with no author (a
  // routine's prompt, a webhook) are nobody's.
  const askedBy = (chatId: string, personId: string, at: number): Effect.Effect<boolean> =>
    Effect.gen(function* () {
      const said = yield* Effect.orDie(
        db.select({ author: messages.authorPersonId }).from(messages).where(and(eq(messages.chatId, chatId), eq(messages.role, "user"), lte(messages.at, at))).orderBy(desc(messages.at)).limit(2)
      )
      if (said[0]?.author) return said[0].author === personId
      const chat = first(yield* Effect.orDie(db.select({ parentId: chats.parentId, createdAt: chats.createdAt }).from(chats).where(eq(chats.id, chatId))))
      return said.length === 1 && chat?.parentId ? yield* askedBy(chat.parentId, personId, chat.createdAt) : false
    })
  return {
    // ---------- the vault (spec 048): everything but the passwords (secrets.ts) ----------
    vaultItems: (ownerId: string) => Effect.orDie(db.select().from(vaultItems).where(eq(vaultItems.ownerId, ownerId)).orderBy(asc(vaultItems.name))),
    vaultItem: (id: string) => Effect.orDie(db.select().from(vaultItems).where(eq(vaultItems.id, id)).pipe(Effect.map(first))),
    vaultIds: () => Effect.orDie(db.select({ id: vaultItems.id }).from(vaultItems).pipe(Effect.map((rows) => rows.map((r) => r.id)))),
    addVaultItem: (item: VaultFields & { id: string; ownerId: string }) => Effect.orDie(db.insert(vaultItems).values({ ...item, createdAt: now(), updatedAt: now() }).returning().pipe(Effect.map((r) => r[0]!))),
    updateVaultItem: (id: string, set: { readonly [K in keyof VaultFields]?: VaultFields[K] | undefined }) => Effect.orDie(db.update(vaultItems).set({ ...set, updatedAt: now() }).where(eq(vaultItems.id, id)).returning().pipe(Effect.map(first))),
    vaultItemUsed: (id: string) => Effect.orDie(db.update(vaultItems).set({ lastUsedAt: now() }).where(eq(vaultItems.id, id)).pipe(Effect.asVoid)),
    removeVaultItem: (id: string) => Effect.orDie(db.delete(vaultItems).where(eq(vaultItems.id, id)).pipe(Effect.asVoid)),
    vaultUses: (id: string, actions: ReadonlyArray<string>) =>
      Effect.orDie(db.select().from(auditEvents).where(and(eq(auditEvents.targetId, id), inArray(auditEvents.action, [...actions]))).orderBy(desc(auditEvents.at)).limit(50)),
    askedBy
  }
}
