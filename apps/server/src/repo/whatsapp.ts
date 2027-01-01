import { and, asc, count, desc, eq, gt, inArray, isNotNull, lt, ne, notInArray, or, sql } from "drizzle-orm"
import { Effect } from "effect"
import { NO_ACTOR } from "#server/access/access"
import { steps, turns, whatsappConversations as conversations, whatsappMessages as messages, whatsappNumbers as numbers } from "../schema"
import type { Core } from "./core"

export type WhatsAppNumberRow = typeof numbers.$inferSelect
export type WhatsAppConversationRow = typeof conversations.$inferSelect
export type WhatsAppMessageRow = typeof messages.$inferSelect
/** Someone as WhatsApp names them: `chat` is the address to keep, `alt` the other one it may have been known by. */
export interface WhatsAppSeen { readonly chat: string; readonly alt?: string | undefined; readonly name?: string | undefined; readonly at?: number | undefined }

// What may still happen to a message in each state. A receipt can overtake the answer to the send.
const BEFORE = { sent: ["sending", "unconfirmed"], delivered: ["sending", "unconfirmed", "sent"], read: ["sending", "unconfirmed", "sent", "delivered"], failed: ["sending"], unconfirmed: ["sending"] } as const

/** The chats where a contact wrote: a conversation's chat now, one that was (its turns spoke for nobody), and every task from them. */
export const contactChats = sql`WITH RECURSIVE down(id) AS (
  SELECT chat_id FROM whatsapp_conversations WHERE chat_id IS NOT NULL UNION SELECT chat_id FROM turns WHERE person_id = ${NO_ACTOR.id} UNION SELECT chats.id FROM chats JOIN down ON chats.parent_id = down.id
) SELECT id FROM down`

export const whatsappRepo = ({ db, first }: Core) => {
  const conversation = (id: string) => Effect.orDie(db.select().from(conversations).where(eq(conversations.id, id)).pipe(Effect.map(first)))
  const updateConversation = (id: string, set: Partial<WhatsAppConversationRow>) =>
    Effect.orDie(db.update(conversations).set(set).where(eq(conversations.id, id)).returning().pipe(Effect.map(first)))
  return {
    // ---------- numbers ----------
    whatsappNumbers: (ownerId?: string) => Effect.orDie(db.select().from(numbers).where(ownerId === undefined ? undefined : eq(numbers.ownerId, ownerId)).orderBy(asc(numbers.createdAt))),
    whatsappNumber: (id: string) => Effect.orDie(db.select().from(numbers).where(eq(numbers.id, id)).pipe(Effect.map(first))),
    addWhatsappNumber: (row: Pick<WhatsAppNumberRow, "id" | "ownerId" | "name" | "createdAt">) => Effect.orDie(db.insert(numbers).values(row).returning().pipe(Effect.map((r) => first(r)!))),
    updateWhatsappNumber: (id: string, set: Partial<WhatsAppNumberRow>) => Effect.orDie(db.update(numbers).set(set).where(eq(numbers.id, id)).pipe(Effect.asVoid)),
    removeWhatsappNumber: (id: string) => Effect.orDie(db.delete(numbers).where(eq(numbers.id, id)).pipe(Effect.asVoid)),

    // ---------- conversations ----------
    whatsappConversation: conversation,
    whatsappConversations: (numberId: string) => Effect.orDie(db.select().from(conversations).where(eq(conversations.numberId, numberId)).orderBy(desc(conversations.lastAt))),
    whatsappChats: (numberIds: ReadonlyArray<string>) =>
      Effect.orDie(
        db.select({ chatId: sql<string>`${conversations.chatId}`, conversationId: conversations.id }).from(conversations).where(and(inArray(conversations.numberId, [...numberIds]), isNotNull(conversations.chatId)))
      ),
    updateWhatsappConversation: updateConversation,
    // Another phone was linked on this number: what was here is someone else's.
    forgetWhatsappConversations: (numberId: string) => Effect.orDie(db.delete(conversations).where(eq(conversations.numberId, numberId)).pipe(Effect.asVoid)),
    /** The conversation with this person, made when there is none. One first known by the hidden id takes the phone number once that is known. */
    seenOnWhatsapp: (numberId: string, { chat, alt, name, at }: WhatsAppSeen) =>
      Effect.orDie(
        db.transaction((tx) =>
          Effect.gen(function* () {
            const known = yield* tx.select().from(conversations).where(and(eq(conversations.numberId, numberId), inArray(conversations.contact, alt ? [chat, alt] : [chat])))
            const kept = known.find((c) => c.agentId) ?? known.find((c) => c.contact === chat) ?? known[0]
            if (!kept) return first(yield* tx.insert(conversations).values({ id: crypto.randomUUID(), numberId, contact: chat, name: name || null, lastAt: at ?? null }).returning())!
            const twins = known.filter((c) => c.id !== kept.id)
            if (twins.length) yield* tx.delete(conversations).where(inArray(conversations.id, twins.map((c) => c.id)))
            const lastAt = Math.max(at ?? 0, ...known.map((c) => c.lastAt ?? 0)) || null
            return first(yield* tx.update(conversations).set({ contact: chat, name: name || kept.name, lastAt }).where(eq(conversations.id, kept.id)).returning())!
          })
        )
      ),
    /** A name from the address book, for a conversation already in the list. */
    nameOnWhatsapp: (numberId: string, { chat, alt, name }: WhatsAppSeen) =>
      Effect.orDie(db.update(conversations).set({ name: name! }).where(and(eq(conversations.numberId, numberId), inArray(conversations.contact, alt ? [chat, alt] : [chat]))).pipe(Effect.asVoid)),
    /** The conversation a Zorel chat works on: the chat itself, or a task that came from it. */
    whatsappOfChat: (chatId: string) =>
      Effect.orDie(
        db.select().from(conversations).where(sql`${conversations.chatId} IN (WITH RECURSIVE up(id) AS (SELECT ${chatId} UNION SELECT parent_id FROM chats JOIN up ON chats.id = up.id WHERE parent_id IS NOT NULL) SELECT id FROM up)`).limit(1).pipe(Effect.map(first))
      ),
    /** Whether a contact wrote in this chat or in one it came from, even if the conversation has left it since. */
    contactWroteIn: (chatId: string) =>
      Effect.orDie(
        db.all<{ id: string }>(sql`WITH RECURSIVE up(id) AS (SELECT ${chatId} UNION SELECT parent_id FROM chats JOIN up ON chats.id = up.id WHERE parent_id IS NOT NULL)
          SELECT id FROM up WHERE id IN (SELECT chat_id FROM whatsapp_conversations) OR EXISTS (SELECT 1 FROM turns WHERE turns.chat_id = up.id AND turns.person_id = ${NO_ACTOR.id}) LIMIT 1`).pipe(Effect.map((r) => r.length > 0))
      ),
    /** The conversations this person gave the agent. */
    whatsappGiven: (agentId: string, ownerId: string) =>
      Effect.orDie(
        db.select({ conversation: conversations }).from(conversations).innerJoin(numbers, eq(numbers.id, conversations.numberId))
          .where(and(eq(conversations.agentId, agentId), eq(numbers.ownerId, ownerId))).orderBy(desc(conversations.lastAt)).pipe(Effect.map((rows) => rows.map((r) => r.conversation)))
      ),
    /** Whether the agent used, in this conversation's chat, anything but `safe`: Zorel's tools are marked as they run, an engine's own by their steps. */
    whatsappReadElsewhere: (c: WhatsAppConversationRow, safe: ReadonlyArray<string>) =>
      c.readElsewhere || !c.chatId
        ? Effect.succeed(c.readElsewhere)
        : Effect.orDie(
            db.select({ id: steps.id }).from(steps).innerJoin(turns, eq(turns.id, steps.turnId))
              .where(and(eq(turns.chatId, c.chatId), or(sql`${steps.tool} is null`, notInArray(steps.tool, [...safe])))).limit(1).pipe(Effect.map((r) => r.length > 0))
          ),

    // ---------- messages ----------
    /** False: it was here already (WhatsApp delivers again what it isn't sure we got). */
    addWhatsappMessage: (row: WhatsAppMessageRow) => Effect.orDie(db.insert(messages).values(row).onConflictDoNothing().returning({ id: messages.id }).pipe(Effect.map((r) => r.length > 0))),
    /** A message about to leave, and today's count with it: a try counts, whatever becomes of it. */
    startWhatsappSend: (numberId: string, count: Pick<WhatsAppNumberRow, "day" | "messagesToday" | "contactsToday">, row: WhatsAppMessageRow) =>
      Effect.orDie(db.transaction((tx) => Effect.andThen(tx.update(numbers).set(count).where(eq(numbers.id, numberId)), tx.insert(messages).values(row)))).pipe(Effect.asVoid),
    whatsappMessage: (conversationId: string, id: string) => Effect.orDie(db.select().from(messages).where(and(eq(messages.conversationId, conversationId), eq(messages.id, id))).pipe(Effect.map(first))),
    /** The latest, oldest first. */
    whatsappMessages: (conversationId: string, limit: number) =>
      Effect.orDie(db.select().from(messages).where(eq(messages.conversationId, conversationId)).orderBy(desc(messages.at), desc(sql`rowid`)).limit(limit).pipe(Effect.map((r) => r.reverse()))),
    unreadWhatsapp: (c: WhatsAppConversationRow) =>
      Effect.orDie(db.select({ n: count() }).from(messages).where(and(eq(messages.conversationId, c.id), eq(messages.fromMe, false), gt(messages.at, c.seenAt))).pipe(Effect.map((r) => first(r)?.n ?? 0))),
    untoldWhatsapp: (conversationId: string, limit: number) =>
      Effect.orDie(db.select().from(messages).where(and(eq(messages.conversationId, conversationId), eq(messages.told, false))).orderBy(desc(messages.at), desc(sql`rowid`)).limit(limit).pipe(Effect.map((r) => r.reverse()))),
    /** The agent has these, and won't be told of what came before them. */
    toldWhatsapp: (conversationId: string, told: ReadonlyArray<WhatsAppMessageRow>) =>
      Effect.orDie(db.update(messages).set({ told: true }).where(and(eq(messages.conversationId, conversationId), or(inArray(messages.id, told.map((m) => m.id)), lt(messages.at, told[0]?.at ?? 0)))).pipe(Effect.asVoid)),
    /** The words of a voice message. Told anew: the agent may have had only its label. */
    heardWhatsapp: (conversationId: string, id: string, text: string) =>
      Effect.orDie(db.update(messages).set({ text, told: false }).where(and(eq(messages.conversationId, conversationId), eq(messages.id, id))).pipe(Effect.asVoid)),
    settleWhatsapp: (numberId: string, ids: ReadonlyArray<string>, state: keyof typeof BEFORE) =>
      Effect.orDie(
        db.update(messages).set({ state }).where(and(
          inArray(messages.id, [...ids]), eq(messages.fromMe, true), inArray(messages.state, [...BEFORE[state]]),
          inArray(messages.conversationId, db.select({ id: conversations.id }).from(conversations).where(eq(conversations.numberId, numberId)))
        )).pipe(Effect.asVoid)
      ),
    /** The server stopped in the middle of these: nobody knows if they left. */
    unconfirmWhatsapp: Effect.orDie(db.update(messages).set({ state: "unconfirmed" }).where(eq(messages.state, "sending")).pipe(Effect.asVoid)),
    /** Whether the contact ever wrote here. */
    heardOnWhatsapp: (conversationId: string) =>
      Effect.orDie(db.select({ id: messages.id }).from(messages).where(and(eq(messages.conversationId, conversationId), eq(messages.fromMe, false))).limit(1).pipe(Effect.map((r) => r.length > 0))),
    /** The conversations where a contact wrote after `since` and the agent wasn't told. */
    waitingOnWhatsapp: (since: number) =>
      Effect.orDie(
        db.selectDistinct({ id: conversations.id }).from(messages).innerJoin(conversations, eq(conversations.id, messages.conversationId))
          .where(and(eq(messages.told, false), eq(messages.fromMe, false), gt(messages.at, since), isNotNull(conversations.agentId))).pipe(Effect.map((r) => r.map((x) => x.id)))
      ),
    /** Another number, linked by anyone here, that is this same phone. */
    whatsappTwin: (id: string, phone: string) => Effect.orDie(db.select({ id: numbers.id }).from(numbers).where(and(eq(numbers.phone, phone), ne(numbers.id, id))).limit(1).pipe(Effect.map((r) => r.length > 0)))
  }
}
