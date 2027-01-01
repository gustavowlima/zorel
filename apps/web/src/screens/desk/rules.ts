// What the customer chats show, as plain functions: who it is, what a row says, and one line of time for the contact's messages and the
// person's own notes to the agent.
import { writtenByPerson, type WhatsAppContact, type WhatsAppConversation, type WhatsAppMessage, type WhatsAppNumber } from "@zorel/client"
import { m } from "./messages"

/** A conversation and the connection it came by. */
export interface Talk { conversation: WhatsAppConversation; number: WhatsAppNumber }
/** "WhatsApp · Shop": where the words go. shortcut: WhatsApp is the one channel; with a second, a number says which it is. */
export const channelOf = (n: Pick<WhatsAppNumber, "name">) => `WhatsApp · ${n.name}`

/** Digits as people read them: a Brazilian number whole, any other after its plus. */
export function phoneText(digits: string): string {
  const br = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(digits)
  return br ? `+55 ${br[1]} ${br[2]}-${br[3]}` : `+${digits}`
}
export const nameOf = (c: Pick<WhatsAppConversation, "name" | "phone">) => c.name || (c.phone ? phoneText(c.phone) : m("hidden"))
/** Enough of the name for a button. */
export const shortName = (name: string) => (/^[+\d]/.test(name) ? name : (name.trim().split(/\s+/)[0] ?? name))

/** What a message says on one line. */
export const lineOf = ({ kind, text }: Pick<WhatsAppMessage, "kind" | "text">) => (kind === "text" ? text : text ? `${m(kind)}: ${text}` : m(kind))

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
export const matches = (query: string, name: string | null, phone: string | null) => {
  const [q, digits] = [plain(query.trim()), query.replace(/\D/g, "")]
  return q === "" || plain(name ?? "").includes(q) || (digits !== "" && (phone ?? "").includes(digits))
}

export type Filter = "all" | "waiting" | "unread"
/** The ones an agent has, the latest first. `asking`: chats with a request open. */
export function shownOf(all: readonly Talk[], asking: ReadonlySet<string>, filter: Filter, query: string) {
  const given = all.filter((x) => x.conversation.agentId !== null).sort((a, b) => (b.conversation.lastAt ?? 0) - (a.conversation.lastAt ?? 0))
  const waits = (c: WhatsAppConversation) => c.chatId !== null && asking.has(c.chatId)
  const rows = given.filter(({ conversation: c }) => (filter === "all" || (filter === "waiting" ? waits(c) : c.unread > 0)) && matches(query, c.name, c.phone))
  return { rows, given: given.length, waiting: given.filter((x) => waits(x.conversation)).length, unread: given.filter((x) => x.conversation.unread > 0).length, waits }
}

/** The one to open on: the latest that waits for the person, else the latest. */
export function firstOf(all: readonly Talk[], asking: ReadonlySet<string>): string | undefined {
  const { rows, waits } = shownOf(all, asking, "all", "")
  return (rows.find((x) => waits(x.conversation)) ?? rows[0])?.conversation.id
}

/** Who can be brought: conversations no agent has, then the phone's contacts that have none yet. */
export interface Candidate { key: string; name: string; phone: string | null; conversationId?: string }
export function candidates(all: readonly WhatsAppConversation[], contacts: readonly WhatsAppContact[], query: string): Candidate[] {
  const phones = new Set(all.map((c) => c.phone).filter(Boolean))
  return [
    ...all.filter((c) => c.agentId === null).map((c) => ({ key: c.id, name: nameOf(c), phone: c.phone, conversationId: c.id })),
    ...contacts.filter((c) => !c.phone || !phones.has(c.phone)).map((c) => ({ key: c.contact, name: c.name || nameOf(c), phone: c.phone }))
  ].filter((c) => matches(query, c.name, c.phone))
}

export type Entry =
  | { kind: "message"; key: string; at: number; message: WhatsAppMessage; /** Who wrote it shows: on our side, when it isn't who wrote the one before. */ signed: boolean }
  | { kind: "notes"; key: string; at: number; notes: Note[] }
export interface Note { key: string; at: number; by: "person" | "agent"; text: string }

/** What the agent's chat has of the person's: the notes they wrote to it, and what it answered to them. Its other words are its own work. */
export function notesOf(messages: ReadonlyArray<{ id: string; role: string; text: string; at: number; authorPersonId?: string | null | undefined }>): Note[] {
  let answering = false
  return messages.flatMap((x): Note[] => {
    if (x.role === "user") answering = writtenByPerson(x)
    return answering && x.text.trim() ? [{ key: x.id, at: x.at, by: x.role === "user" ? "person" : "agent", text: x.text }] : []
  })
}

const signature = (x: WhatsAppMessage) => `${x.from}:${x.agentId}:${x.approved}`
export function timeline(messages: readonly WhatsAppMessage[], notes: readonly Note[]): Entry[] {
  const said = messages.map((message, i): Entry => {
    const before = messages[i - 1]
    return { kind: "message", key: message.id, at: message.at, message, signed: message.from !== "contact" && (!before || signature(before) !== signature(message)) }
  })
  const all = [...said, ...notes.map((n): Entry => ({ kind: "notes", key: n.key, at: n.at, notes: [n] }))].sort((a, b) => a.at - b.at)
  // A note and what the agent said to it, with no message between them, are one card.
  return all.reduce<Entry[]>((rows, e) => {
    const before = rows.at(-1)
    if (e.kind === "notes" && before?.kind === "notes" && sameDay(before.at, e.at)) before.notes.push(...e.notes)
    else rows.push(e)
    return rows
  }, [])
}
export const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()
