// The lines the WhatsApp program speaks (native/whatsapp/PROTOCOL.md), as shapes.
import { Schema } from "effect"

export const PROTOCOL = 1

const Kind = Schema.Literals(["text", "image", "video", "voice", "audio", "document", "sticker", "location", "contact", "poll"])
const Text = Schema.String
const who = { chat: Text, alt: Schema.optionalKey(Text), name: Schema.optionalKey(Text) }

/** A voice message's sound. The program makes `ref` and is the only one that can read it. */
const Recording = Schema.Struct({ ref: Text, seconds: Schema.Number, wave: Schema.Array(Schema.Number) })

export const LinkEvent = Schema.Union([
  Schema.Struct({ method: Schema.Literal("ready"), params: Schema.Struct({ protocol: Schema.Number }) }),
  Schema.Struct({ method: Schema.Literal("qr"), params: Schema.Struct({ code: Text, expires: Schema.Number }) }),
  Schema.Struct({ method: Schema.Literal("connected"), params: Schema.Struct({ phone: Text }) }),
  Schema.Struct({
    method: Schema.Literal("disconnected"),
    params: Schema.Struct({ reason: Schema.Literals(["network", "logged_out", "replaced", "temp_banned", "client_outdated", "connect_failed", "qr_timeout", "pair_failed", "passkey_needed"]), retrying: Schema.Boolean })
  }),
  Schema.Struct({ method: Schema.Literal("message"), params: Schema.Struct({ ...who, id: Text, fromMe: Schema.Boolean, at: Schema.Number, kind: Kind, text: Text, audio: Schema.optionalKey(Recording) }) }),
  Schema.Struct({ method: Schema.Literal("receipt"), params: Schema.Struct({ ids: Schema.Array(Text), state: Schema.Literals(["delivered", "read"]), at: Schema.Number }) }),
  Schema.Struct({ method: Schema.Literal("contact"), params: Schema.Struct({ ...who, lastAt: Schema.optionalKey(Schema.Number) }) })
])
export type LinkEvent = typeof LinkEvent.Type
export type Incoming = Extract<LinkEvent, { method: "message" | "receipt" | "contact" }>
export type IncomingMessage = Extract<LinkEvent, { method: "message" }>["params"]

export const Contacts = Schema.Array(Schema.Struct({ chat: Text, alt: Schema.optionalKey(Text), name: Text }))
export type Contacts = typeof Contacts.Type

/** What a request can fail with. `gone`: the program itself ended. */
export const CODES = ["bad_request", "not_linked", "not_connected", "refused", "unconfirmed", "failed"] as const
export type Code = (typeof CODES)[number] | "gone"
