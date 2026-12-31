import type { WhatsAppConversation, WhatsAppMessage, WhatsAppNumber } from "@zorel/client"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: () => () => {},
  whatsapp: { conversations: vi.fn(), messages: vi.fn(), write: vi.fn(), seen: vi.fn(), takeOver: vi.fn(), handBack: vi.fn(), contacts: vi.fn(), start: vi.fn(), give: vi.fn() },
  approvals: { decide: vi.fn() },
  chats: { isAdminsOnly: () => false, send: vi.fn() }
}))
vi.mock("../../engine", () => ({ engine }))
vi.mock("../chat/use-chat-log", () => ({
  useChatLog: () => ({ chat: { pending: 0, lives: [], messages: [{ id: "n1", role: "user", text: "Be kind to her", at: 2, authorPersonId: "p1" }] } })
}))
// The real one has the drafts, the microphone and the files; here, a field that sends.
vi.mock("../chat/composer/message-box", () => ({
  MessageBox: ({ placeholder, onSubmit, onTextChange, initialText, bar }: { placeholder: string; onSubmit: (d: { text: string }) => void; onTextChange: (t: string) => void; initialText: string; bar: React.ReactNode }) => (
    <div>{bar}<input aria-label={placeholder} defaultValue={initialText} onChange={(e) => onTextChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && onSubmit({ text: e.currentTarget.value })} /></div>
  )
}))

import { agent, approval, Shell } from "../../shell/test-support"
import DeskScreen from "./index"

setLocale("en")
const number = (id: string, name: string) => ({ id, name, phone: "5511900000000", state: "connected", problem: null, qr: null, dailyMessages: 50, dailyContacts: 5, pauseMinutes: 60, messagesToday: 0, contactsToday: 0, createdAt: 1 }) as WhatsAppNumber
const conversation = (id: string, over: Partial<WhatsAppConversation> = {}): WhatsAppConversation => ({ id, name: `${id} Silva`, phone: "5511987654321", lastAt: 5, agentId: "a1", chatId: `chat-${id}`, alone: false, pausedUntil: null, last: null, unread: 0, ...over })
const message = (id: string, from: WhatsAppMessage["from"], over: Partial<WhatsAppMessage> = {}): WhatsAppMessage => ({ id, from, agentId: from === "agent" ? "a1" : null, approved: false, kind: "text", text: id, at: 1, state: from === "contact" ? "received" : "read", ...over })

const numbers = [number("n1", "Shop"), number("n2", "Help")]
const open = (over: Record<string, unknown> = {}, at = "/Marta") =>
  render(
    <Shell at={at} data={{ agents: [agent("a1", "Bia")], desk: { asked: true, available: true, numbers, conversationOf: new Map() }, ...over }}>
      <DeskScreen />
    </Shell>
  )
beforeEach(() => {
  vi.clearAllMocks()
  for (const f of [...Object.values(engine.whatsapp), engine.approvals.decide, engine.chats.send]) f.mockResolvedValue({})
  engine.whatsapp.conversations.mockImplementation((id: string) => Promise.resolve(id === "n1" ? [conversation("Marta", { unread: 1 })] : [conversation("Caio", { lastAt: 9 })]))
  engine.whatsapp.messages.mockResolvedValue([message("How much?", "contact"), message("It is 10", "agent", { approved: true, at: 3 }), message("Call me", "zorel", { at: 4 }), message("From home", "phone", { at: 5 })])
})
afterEach(cleanup)

test("a conversation says by which connection it came, and who wrote each message on our side; opening it reads it", async () => {
  open()
  const talk = await screen.findByRole("region", { name: "Marta Silva" })
  expect((await screen.findAllByText(/WhatsApp · Shop/)).length).toBeGreaterThan(0)
  expect(await within(talk).findByText(/you approved/)).toBeTruthy()
  expect(within(talk).getByText(/on the phone/)).toBeTruthy()
  expect(within(talk).getByText("Only you and Bia")).toBeTruthy()
  await waitFor(() => expect(engine.whatsapp.seen).toHaveBeenCalledWith("Marta"))
})

test("words for the agent never go to the contact, and each keeps its draft", async () => {
  open()
  fireEvent.change(await screen.findByLabelText("Write to Marta on WhatsApp"), { target: { value: "Hello Marta" } })
  fireEvent.click(screen.getByRole("radio", { name: "To Bia" }))
  const note = screen.getByLabelText("Guide Bia on this conversation") as HTMLInputElement
  expect(note.value).toBe("")
  fireEvent.change(note, { target: { value: "Offer 10%" } })
  fireEvent.keyDown(note, { key: "Enter" })
  await waitFor(() => expect(engine.chats.send).toHaveBeenCalledWith("chat-Marta", { text: "Offer 10%" }))
  expect(engine.whatsapp.write).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("radio", { name: "To Marta" }))
  const back = screen.getByLabelText("Write to Marta on WhatsApp") as HTMLInputElement
  expect(back.value).toBe("Hello Marta")
  fireEvent.keyDown(back, { key: "Enter" })
  await waitFor(() => expect(engine.whatsapp.write).toHaveBeenCalledWith("Marta", "Hello Marta"))
})

test("a note while the agent's message waits is the no to it, with what to change", async () => {
  open({ needsYou: [approval("ask", { chatId: "chat-Marta", turnId: "t1", actionHash: "h" })] })
  fireEvent.click(await screen.findByRole("radio", { name: "To Bia" }))
  const note = screen.getByLabelText("Tell Bia what to change")
  fireEvent.change(note, { target: { value: "Say 20" } })
  fireEvent.keyDown(note, { key: "Enter" })
  await waitFor(() => expect(engine.approvals.decide).toHaveBeenCalledWith("ask", "denied", "Say 20", "h"))
  expect(engine.chats.send).not.toHaveBeenCalled()
})

test("taking over, and giving back", async () => {
  open()
  fireEvent.click(await screen.findByRole("button", { name: "Take over" }))
  await waitFor(() => expect(engine.whatsapp.takeOver).toHaveBeenCalledWith("Marta"))
  cleanup()
  engine.whatsapp.conversations.mockResolvedValue([conversation("Marta", { pausedUntil: Date.now() + 60_000 })])
  open()
  fireEvent.click(await screen.findByRole("button", { name: "Give back to Bia" }))
  await waitFor(() => expect(engine.whatsapp.handBack).toHaveBeenCalledWith("Marta"))
})

test("with no number it offers to link one, but not while the list still loads", () => {
  open({ desk: { asked: false, available: true, numbers: [], conversationOf: new Map() } }, "/")
  expect(screen.queryByRole("button", { name: "Link a number" })).toBeNull()
  cleanup()
  open({ desk: { asked: true, available: true, numbers: [], conversationOf: new Map() } }, "/")
  expect(screen.getByRole("button", { name: "Link a number" })).toBeTruthy()
})
