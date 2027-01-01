// The decisions about a WhatsApp conversation (spec 065), as plain functions: who may be answered, when, how often and how fast.
import type { WhatsAppConversationRow, WhatsAppMessageRow, WhatsAppNumberRow } from "../repo/whatsapp"

/** How fast things go. Mutable so tests need not wait. */
export const PACE = {
  quietMs: 8_000, // the contact stopped writing: their messages go to the agent as one
  burstMs: 30_000, // or they never stop
  gapMs: [4_000, 9_000] as readonly [number, number], // between two messages of a number, at random
  typingMs: (text: string) => Math.min(6_000, Math.max(1_500, 1_000 + text.length * 45)),
  busyMs: 3_000, // looking again whether the agent is free
  hearMs: 6 * 60_000, // to fetch and transcribe a voice message (100 s take about 20 on a modest machine); the agent waits for it
  tellMs: 250, // what changed goes to the person's screens together
  restartMs: 1_000, // after the program dies; it doubles, up to:
  restartMaxMs: 5 * 60_000
}
/** An older message doesn't call the agent: after a day offline it would answer yesterday's. It still reads it with the next one. */
export const FRESH_MS = 10 * 60_000
export const TEXT_MAX = 10_000 // WhatsApp allows 65,536; past this it is no conversation
export const MESSAGE_MAX = 2_000 // what the approval card shows whole
/** The tools that reach nothing outside the conversation. */
export const INSIDE = ["zorel_whatsapp_chats", "zorel_whatsapp_read", "zorel_whatsapp_send", "zorel_read_skill", "zorel_pass"]

/** The rule "Always allow" keeps on the agent for one conversation. */
export const aloneKey = (conversationId: string) => `whatsapp:${conversationId}`

export type Refusal = "taken" | "paused" | "messages" | "contacts" | "offline" | "changed"

/** Today's count: yesterday's starts over. */
export const countOn = (number: Pick<WhatsAppNumberRow, "day" | "messagesToday" | "contactsToday">, day: string) =>
  number.day === day ? { day, messagesToday: number.messagesToday, contactsToday: number.contactsToday } : { day, messagesToday: 0, contactsToday: 0 }

/** What can be turned into words. */
export const isVoice = (m: Pick<WhatsAppMessageRow, "kind">) => m.kind === "voice" || m.kind === "audio"

export const isPaused = (c: Pick<WhatsAppConversationRow, "pausedUntil">, now: number) => (c.pausedUntil ?? 0) > now

/** Why this agent may not write to the contact now; undefined: it may. */
export function refusalOf({ conversation: c, number, agentId, runs, day, now }: { conversation: WhatsAppConversationRow | undefined; number: WhatsAppNumberRow | undefined; agentId: string; runs: boolean; day: string; now: number }): Refusal | undefined {
  if (!c || !number || !runs || c.agentId !== agentId) return "taken"
  if (isPaused(c, now)) return "paused"
  const count = countOn(number, day)
  if (count.messagesToday >= number.dailyMessages) return "messages"
  if (c.lastAt === null && count.contactsToday >= number.dailyContacts) return "contacts"
  return undefined
}

/** Whether "answers alone" can hold for a message at all: from the conversation's own chat, to someone who wrote, with nothing read elsewhere. */
export const canGoAlone = (o: { ownChat: boolean; heard: boolean; readElsewhere: boolean }) => o.ownChat && o.heard && !o.readElsewhere

/** Whether these messages call the agent now. */
export const wakes = (messages: ReadonlyArray<Pick<WhatsAppMessageRow, "fromMe" | "at">>, now: number) => messages.some((m) => !m.fromMe && m.at > now - FRESH_MS)
