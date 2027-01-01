// WhatsApp (spec 065): the numbers people linked, their conversations, and the messages of the conversations an agent was given.
// The session's keys are not here: they are a file of the program that holds the connection.
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import { agents, chats } from "../schema"

/** `ref`: where the sound is, sealed by the program that holds the session. `wave`: up to 64 heights, 0 to 100. */
export interface Recording { readonly ref: string; readonly seconds: number; readonly wave: ReadonlyArray<number> }

export const whatsappNumbers = sqliteTable(
  "whatsapp_numbers",
  {
    id: text().primaryKey(),
    ownerId: text("owner_id").notNull(), // the admin who linked it: only they see it
    name: text().notNull(),
    phone: text(), // digits; null: no phone has scanned yet
    dailyMessages: integer("daily_messages").notNull().default(50),
    dailyContacts: integer("daily_contacts").notNull().default(5),
    pauseMinutes: integer("pause_minutes").notNull().default(60),
    // Today's count, kept here and not read from the messages: taking a conversation back erases those.
    day: text().notNull().default(""), // the owner's date
    messagesToday: integer("messages_today").notNull().default(0),
    contactsToday: integer("contacts_today").notNull().default(0),
    createdAt: integer("created_at").notNull()
  },
  (t) => [index("whatsapp_numbers_by_owner").on(t.ownerId)]
)

export const whatsappConversations = sqliteTable(
  "whatsapp_conversations",
  {
    id: text().primaryKey(),
    numberId: text("number_id").notNull().references(() => whatsappNumbers.id, { onDelete: "cascade" }),
    contact: text().notNull(), // WhatsApp's address: a phone number, or a hidden id until the number is known
    name: text(),
    lastAt: integer("last_at"), // null: never talked
    agentId: text("agent_id").references(() => agents.id, { onDelete: "set null" }), // null: only the name and the time above are kept
    chatId: text("chat_id").references(() => chats.id, { onDelete: "set null" }), // where the agent works on it
    readElsewhere: integer("read_elsewhere", { mode: "boolean" }).notNull().default(false), // in that chat the agent used a tool that reaches past this conversation
    pausedUntil: integer("paused_until"), // the person is answering: from their phone, or in Zorel
    seenAt: integer("seen_at").notNull().default(0) // the person looked at it in Zorel up to here
  },
  (t) => [uniqueIndex("whatsapp_conversations_by_contact").on(t.numberId, t.contact), index("whatsapp_conversations_by_agent").on(t.agentId), index("whatsapp_conversations_by_chat").on(t.chatId)]
)

// Only while the conversation has an agent: a trigger (in the migration) erases them when it loses it, however that happens.
export const whatsappMessages = sqliteTable(
  "whatsapp_messages",
  {
    conversationId: text("conversation_id").notNull().references(() => whatsappConversations.id, { onDelete: "cascade" }),
    id: text().notNull(), // WhatsApp's
    fromMe: integer("from_me", { mode: "boolean" }).notNull(),
    agentId: text("agent_id"), // who wrote it, when an agent did
    personId: text("person_id"), // who wrote it in Zorel or, with an agent, who let it go; fromMe with neither: the person, on their phone
    kind: text({ enum: ["text", "image", "video", "voice", "audio", "document", "sticker", "location", "contact", "poll"] }).notNull(),
    text: text().notNull(),
    audio: text({ mode: "json" }).$type<Recording>(), // of a voice message: its sound stays at WhatsApp
    at: integer().notNull(),
    state: text({ enum: ["received", "sending", "sent", "delivered", "read", "failed", "unconfirmed"] }).notNull(),
    told: integer({ mode: "boolean" }).notNull() // the agent has it in its chat
  },
  (t) => [primaryKey({ columns: [t.conversationId, t.id] }), index("whatsapp_messages_by_time").on(t.conversationId, t.at)]
)
