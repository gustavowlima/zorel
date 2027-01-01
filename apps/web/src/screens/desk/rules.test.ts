import type { WhatsAppConversation, WhatsAppMessage, WhatsAppNumber } from "@zorel/client"
import { expect, test } from "vitest"
import { candidates, firstOf, notesOf, phoneText, shownOf, timeline, type Talk } from "./rules"

const conversation = (id: string, over: Partial<WhatsAppConversation> = {}): WhatsAppConversation => ({ id, name: id, phone: null, lastAt: 1, agentId: "a1", chatId: `chat-${id}`, alone: false, pausedUntil: null, last: null, unread: 0, ...over })
const message = (id: string, from: WhatsAppMessage["from"], at: number, over: Partial<WhatsAppMessage> = {}): WhatsAppMessage => ({ id, from, agentId: from === "agent" ? "a1" : null, approved: false, kind: "text", text: id, at, state: "sent", audio: null, hearing: null, ...over })
const shop = { id: "n1", name: "Shop" } as WhatsAppNumber
const help = { id: "n2", name: "Help" } as WhatsAppNumber

test("a phone number reads as people write it", () => {
  expect(phoneText("5511987654321")).toBe("+55 11 98765-4321")
  expect(phoneText("14155550100")).toBe("+14155550100")
})

test("the list mixes the connections, the latest first, and leaves out who no agent answers", () => {
  const talks: Talk[] = [
    { conversation: conversation("José", { lastAt: 1, unread: 2, phone: "5511987654321" }), number: shop },
    { conversation: conversation("Marta", { lastAt: 3 }), number: help },
    { conversation: conversation("private", { agentId: null, lastAt: 9 }), number: shop }
  ]
  const names = (filter: Parameters<typeof shownOf>[2], query = "") => shownOf(talks, new Set(["chat-Marta"]), filter, query).rows.map((x) => x.conversation.id)
  expect(names("all")).toEqual(["Marta", "José"])
  expect(names("waiting")).toEqual(["Marta"])
  expect(names("unread")).toEqual(["José"])
  expect(names("all", "jose")).toEqual(["José"])
  expect(names("all", "98765-43")).toEqual(["José"])
})

test("who can be brought: conversations without an agent, then contacts that have none", () => {
  const all = [conversation("Ana", { agentId: null, phone: "551" }), conversation("Bia", { phone: "552" })]
  const contacts = [{ contact: "551@x", name: "Ana", phone: "551" }, { contact: "552@x", name: "Bia", phone: "552" }, { contact: "553@x", name: "Caio", phone: "553" }]
  expect(candidates(all, contacts, "").map((c) => [c.name, c.conversationId])).toEqual([["Ana", "Ana"], ["Caio", undefined]])
})

test("only the person's notes and their answers come from the agent's chat, never what it does with a customer's message", () => {
  const notes = notesOf([
    { id: "1", role: "user", text: "WhatsApp: new…", at: 1, authorPersonId: "nobody" },
    { id: "2", role: "assistant", text: "its own work", at: 2 },
    { id: "3", role: "user", text: "Offer 10%", at: 3, authorPersonId: "p1" },
    { id: "4", role: "assistant", text: "", at: 4 },
    { id: "5", role: "assistant", text: "Will do", at: 5 },
    { id: "6", role: "user", text: "WhatsApp: new…", at: 6, authorPersonId: "nobody" },
    { id: "7", role: "assistant", text: "its own work again", at: 7 }
  ])
  expect(notes.map((n) => n.key)).toEqual(["3", "5"])
})

test("our side is signed whenever who wrote changes; notes fall in their time, a run of them as one card", () => {
  const all = timeline(
    [message("hi", "contact", 1), message("a", "agent", 2), message("b", "agent", 3), message("c", "agent", 4, { approved: true }), message("d", "zorel", 7), message("e", "phone", 8)],
    [{ key: "n", at: 5, by: "person", text: "x" }, { key: "o", at: 6, by: "agent", text: "y" }, { key: "p", at: 9, by: "person", text: "z" }]
  )
  expect(all.map((e) => (e.kind === "notes" ? e.notes.map((n) => n.key).join("+") : `${e.key}${e.signed ? "*" : ""}`))).toEqual(["hi", "a*", "b", "c*", "n+o", "d*", "e*", "p"])
})

test("it opens on the latest that waits for the person, else the latest; never on one no agent has", () => {
  const talks: Talk[] = [
    { conversation: conversation("private", { agentId: null, lastAt: 9 }), number: shop },
    { conversation: conversation("Marta", { lastAt: 3 }), number: help },
    { conversation: conversation("José", { lastAt: 1 }), number: shop }
  ]
  expect(firstOf(talks, new Set())).toBe("Marta")
  expect(firstOf(talks, new Set(["chat-José"]))).toBe("José")
  expect(firstOf(talks.slice(0, 1), new Set())).toBeUndefined()
})
