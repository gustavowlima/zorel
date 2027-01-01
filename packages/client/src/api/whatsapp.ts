// WhatsApp (spec 065): the numbers the person linked, the conversations an agent answers, and the person's own part in them.
import { WhatsAppContact, WhatsAppConversation, WhatsAppMessage, WhatsAppNumber } from "@zorel/contracts"
import { Schema } from "effect"
import type { Client } from "../client"

const Overview = Schema.Struct({
  available: Schema.Boolean,
  numbers: Schema.Array(WhatsAppNumber),
  chats: Schema.Array(Schema.Struct({ chatId: Schema.String, conversationId: Schema.String }))
})
export type WhatsAppOverview = typeof Overview.Type
export type { WhatsAppContact, WhatsAppConversation, WhatsAppMessage, WhatsAppNumber, WhatsAppProblem } from "@zorel/contracts"
type Limits = Partial<Pick<WhatsAppNumber, "name" | "dailyMessages" | "dailyContacts" | "pauseMinutes">>

const number = (id: string) => `/api/whatsapp/numbers/${id}`
const talk = (id: string) => `/api/whatsapp/conversations/${id}`

/** A message of an agent's WhatsApp chat that a person wrote to it. The others bring what arrived from outside, in nobody's name. */
export const writtenByPerson = (m: { role: string; authorPersonId?: string | null | undefined }) => m.role === "user" && m.authorPersonId !== "nobody"

export const whatsappApi = (client: Client) => ({
  overview: () => client.get("/api/whatsapp", Overview),
  /** Starts linking a new number: its QR code comes in the overview a moment later. */
  addNumber: (name: string) => client.post("/api/whatsapp/numbers", { name }, WhatsAppNumber),
  linkAgain: (id: string) => client.post(`${number(id)}/link`, {}, WhatsAppNumber),
  updateNumber: (id: string, limits: Limits) => client.patch(number(id), limits, WhatsAppNumber),
  /** told: WhatsApp knows; else the person removes the device on the phone. */
  removeNumber: (id: string) => client.delete(number(id), Schema.Struct({ told: Schema.Boolean })),
  conversations: (numberId: string) => client.get(`${number(numberId)}/conversations`, Schema.Array(WhatsAppConversation)),
  contacts: (numberId: string) => client.get(`${number(numberId)}/contacts`, Schema.Array(WhatsAppContact)),
  /** The conversation with someone of the address book who hasn't written yet. */
  start: (numberId: string, contact: string) => client.post(`${number(numberId)}/conversations`, { contact }, WhatsAppConversation),
  /** null takes it back, and erases its messages here. */
  give: (id: string, agentId: string | null, alone: boolean) => client.put(`${talk(id)}/agent`, { agentId, alone }, WhatsAppConversation),
  messages: (id: string) => client.get(`${talk(id)}/messages`, Schema.Array(WhatsAppMessage)),
  write: (id: string, text: string) => client.post(`${talk(id)}/messages`, { text }, WhatsAppMessage),
  hear: (id: string, messageId: string) => client.post(`${talk(id)}/messages/${encodeURIComponent(messageId)}/hear`, {}, Schema.Unknown),
  /** Where a voice message's sound is: bytes, not JSON, so the platform's download reads it. */
  audioPath: (id: string, messageId: string) => `${talk(id)}/messages/${encodeURIComponent(messageId)}/audio`,
  seen: (id: string) => client.post(`${talk(id)}/seen`, {}, Schema.Unknown),
  takeOver: (id: string) => client.post(`${talk(id)}/pause`, {}, WhatsAppConversation),
  handBack: (id: string) => client.post(`${talk(id)}/resume`, {}, WhatsAppConversation)
})
