// WhatsApp (spec 065): the numbers an admin linked, their conversations, and which agent answers each. Everything here is
// seen only by the admin who linked the number.
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiError, HttpApiGroup, HttpApiSchema } from "effect/http-api"
import { Id, Millis, Name } from "./entities"

/** What stopped a number until the person acts. The program's own reasons (native/whatsapp/PROTOCOL.md), and Zorel's: `taken` (that phone is linked here already) and `crashed`. */
export const WhatsAppProblem = Schema.Literals(["logged_out", "replaced", "temp_banned", "client_outdated", "connect_failed", "qr_timeout", "pair_failed", "passkey_needed", "taken", "crashed"])
export type WhatsAppProblem = typeof WhatsAppProblem.Type

export const WhatsAppNumber = Schema.Struct({
  id: Id,
  name: Schema.String,
  phone: Schema.NullOr(Schema.String), // digits; null: no phone has scanned yet
  state: Schema.Literals(["connecting", "linking", "connected", "stopped"]),
  problem: Schema.NullOr(WhatsAppProblem),
  qr: Schema.NullOr(Schema.Struct({ code: Schema.String, expiresAt: Millis })), // while linking: the text the QR code must hold, drawn by the client
  dailyMessages: Schema.Number,
  dailyContacts: Schema.Number,
  pauseMinutes: Schema.Number,
  messagesToday: Schema.Number,
  contactsToday: Schema.Number,
  createdAt: Millis
}).annotate({ identifier: "WhatsAppNumber" })
export type WhatsAppNumber = typeof WhatsAppNumber.Type

const between = (min: number, max: number) => Schema.Int.check(Schema.isBetween({ minimum: min, maximum: max }))
export const WhatsAppNumberPatch = Schema.Struct({
  name: Schema.optionalKey(Name),
  dailyMessages: Schema.optionalKey(between(1, 500)),
  dailyContacts: Schema.optionalKey(between(0, 50)),
  pauseMinutes: Schema.optionalKey(between(5, 1440)) // how long the agent stays out after the person answers from their phone
}).annotate({ identifier: "WhatsAppNumberPatch" })
export type WhatsAppNumberPatch = typeof WhatsAppNumberPatch.Type

export const WhatsAppMessage = Schema.Struct({
  id: Schema.String,
  from: Schema.Literals(["contact", "agent", "zorel", "phone"]), // zorel, phone: the person, and where they wrote it
  agentId: Schema.NullOr(Id),
  approved: Schema.Boolean, // the agent's, after the person said yes
  kind: Schema.Literals(["text", "image", "video", "voice", "audio", "document", "sticker", "location", "contact", "poll"]),
  text: Schema.String, // of what isn't text, its caption; of a voice message, its words as a speech model on this server heard them
  at: Millis,
  state: Schema.Literals(["received", "sending", "sent", "delivered", "read", "failed", "unconfirmed"]),
  audio: Schema.NullOr(Schema.Struct({ seconds: Schema.Number, wave: Schema.Array(Schema.Number) })), // a voice message that can be played; wave: up to 64 heights, 0 to 100
  hearing: Schema.NullOr(Schema.Literals(["now", "failed"])) // a voice message being turned into words, or that couldn't be
}).annotate({ identifier: "WhatsAppMessage" })
export type WhatsAppMessage = typeof WhatsAppMessage.Type

/** Without an agent there is only a name and a time (the privacy rule). */
export const WhatsAppConversation = Schema.Struct({
  id: Id,
  name: Schema.NullOr(Schema.String),
  phone: Schema.NullOr(Schema.String), // digits; null: WhatsApp hides it
  lastAt: Schema.NullOr(Millis), // null: never talked
  agentId: Schema.NullOr(Id),
  chatId: Schema.NullOr(Id), // the Zorel chat where the agent works on it
  alone: Schema.Boolean, // the agent may answer without asking, within the limits of spec 065
  pausedUntil: Schema.NullOr(Millis), // the person is answering
  last: Schema.NullOr(WhatsAppMessage),
  unread: Schema.Number
}).annotate({ identifier: "WhatsAppConversation" })
export type WhatsAppConversation = typeof WhatsAppConversation.Type

/** Someone in the phone's address book. `contact` is what POST …/conversations takes. */
export const WhatsAppContact = Schema.Struct({ contact: Schema.String, name: Schema.String, phone: Schema.NullOr(Schema.String) }).annotate({ identifier: "WhatsAppContact" })
export type WhatsAppContact = typeof WhatsAppContact.Type

/** The program isn't on this computer, or the number isn't running. */
export class WhatsAppUnavailable extends Schema.Error<WhatsAppUnavailable>("zorel/WhatsAppUnavailable")({ _tag: Schema.tag("WhatsAppUnavailable") }, { httpApiStatus: 503 }) {}

const params = { id: Id }
export const WhatsAppGroup = HttpApiGroup.make("whatsapp")
  // chats: the agents' chats that belong to a conversation, so a client shows them there and not among the person's own.
  .add(HttpApiEndpoint.get("numbers", "/api/whatsapp", { success: Schema.Struct({ available: Schema.Boolean, numbers: Schema.Array(WhatsAppNumber), chats: Schema.Array(Schema.Struct({ chatId: Id, conversationId: Id })) }) }))
  // Makes the number and starts linking: its QR code comes in the list a moment later.
  .add(HttpApiEndpoint.post("create", "/api/whatsapp/numbers", { payload: Schema.Struct({ name: Name }), success: WhatsAppNumber, error: WhatsAppUnavailable }))
  // Connects a stopped number again, with a new QR code when its phone unlinked it.
  .add(HttpApiEndpoint.post("link", "/api/whatsapp/numbers/:id/link", { params, success: WhatsAppNumber, error: [HttpApiError.NotFound, WhatsAppUnavailable] }))
  .add(HttpApiEndpoint.patch("update", "/api/whatsapp/numbers/:id", { params, payload: WhatsAppNumberPatch, success: WhatsAppNumber, error: HttpApiError.NotFound }))
  // Unlinks it and erases its session, conversations and messages. told: WhatsApp knows; else the person removes the device on the phone.
  .add(HttpApiEndpoint.delete("remove", "/api/whatsapp/numbers/:id", { params, success: Schema.Struct({ told: Schema.Boolean }), error: HttpApiError.NotFound }))
  .add(HttpApiEndpoint.get("conversations", "/api/whatsapp/numbers/:id/conversations", { params, success: Schema.Array(WhatsAppConversation), error: HttpApiError.NotFound }))
  .add(HttpApiEndpoint.get("contacts", "/api/whatsapp/numbers/:id/contacts", { params, success: Schema.Array(WhatsAppContact), error: [HttpApiError.NotFound, WhatsAppUnavailable] }))
  // A conversation with someone in the address book who hasn't written yet.
  .add(HttpApiEndpoint.post("start", "/api/whatsapp/numbers/:id/conversations", { params, payload: Schema.Struct({ contact: Schema.String }), success: WhatsAppConversation, error: [HttpApiError.NotFound, WhatsAppUnavailable] }))
  // Gives it to an agent, or takes it back (null), which erases its messages.
  .add(HttpApiEndpoint.put("give", "/api/whatsapp/conversations/:id/agent", { params, payload: Schema.Struct({ agentId: Schema.NullOr(Id), alone: Schema.Boolean }), success: WhatsAppConversation, error: HttpApiError.NotFound }))
  // What was said since an agent has it, oldest first.
  .add(HttpApiEndpoint.get("messages", "/api/whatsapp/conversations/:id/messages", { params, success: Schema.Array(WhatsAppMessage), error: HttpApiError.NotFound }))
  // The person answers the contact themselves; the agent steps aside, as when they answer from their phone.
  .add(HttpApiEndpoint.post("write", "/api/whatsapp/conversations/:id/messages", { params, payload: Schema.Struct({ text: Schema.String.check(Schema.isPattern(/\S/), Schema.isMaxLength(4096)) }), success: WhatsAppMessage, error: [HttpApiError.NotFound, WhatsAppUnavailable] }))
  // Turns a voice message that has no words yet into text. The words come with the messages.
  .add(HttpApiEndpoint.post("hear", "/api/whatsapp/conversations/:id/messages/:messageId/hear", { params: { ...params, messageId: Schema.String }, success: HttpApiSchema.NoContent, error: [HttpApiError.NotFound, WhatsAppUnavailable] }))
  // The sound of a voice message, fetched from WhatsApp now.
  .add(HttpApiEndpoint.get("listen", "/api/whatsapp/conversations/:id/messages/:messageId/audio", { params: { ...params, messageId: Schema.String }, success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array({ contentType: "audio/wav" })), error: [HttpApiError.NotFound, WhatsAppUnavailable] }))
  .add(HttpApiEndpoint.post("seen", "/api/whatsapp/conversations/:id/seen", { params, success: HttpApiSchema.NoContent, error: HttpApiError.NotFound }))
  // The person takes over without writing yet.
  .add(HttpApiEndpoint.post("pause", "/api/whatsapp/conversations/:id/pause", { params, success: WhatsAppConversation, error: HttpApiError.NotFound }))
  // The person is done answering: the agent goes on now instead of when the pause ends.
  .add(HttpApiEndpoint.post("resume", "/api/whatsapp/conversations/:id/resume", { params, success: WhatsAppConversation, error: HttpApiError.NotFound }))
