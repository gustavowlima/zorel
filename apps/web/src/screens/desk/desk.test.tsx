import type { WhatsAppConversation, WhatsAppMessage, WhatsAppNumber } from "@zorel/client"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { useImperativeHandle, useState } from "react"
import { Route, Routes } from "react-router"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({
  changes: () => () => {},
  whatsapp: { conversations: vi.fn(), messages: vi.fn(), write: vi.fn(), seen: vi.fn(), takeOver: vi.fn(), handBack: vi.fn(), contacts: vi.fn(), start: vi.fn(), give: vi.fn(), hear: vi.fn() },
  meetings: { dictation: vi.fn(), downloadSpeechModel: vi.fn() },
  approvals: { decide: vi.fn() },
  chats: { isAdminsOnly: () => false, send: vi.fn() }
}))
vi.mock("../../engine", () => ({ engine }))
vi.mock("../chat/use-chat-log", () => ({
  useChatLog: () => ({ chat: { pending: 0, lives: [], messages: [{ id: "n1", role: "user", text: "Be kind to her", at: 2, authorPersonId: "p1" }] } })
}))
// The real one has the microphone and the files; here, a field that sends and takes back what didn't go.
vi.mock("../chat/composer/message-box", () => ({
  MessageBox: ({ placeholder, onSubmit, onDraftChange, initialText, bar, ref }: { placeholder: string; onSubmit: (d: { text: string; files: File[] }) => void; onDraftChange: (d: { text: string; files: File[] }) => void; initialText: string; bar: React.ReactNode; ref: React.Ref<unknown> }) => {
    const [text, setText] = useState(initialText)
    const put = (next: string) => (setText(next), onDraftChange({ text: next, files: [] }))
    useImperativeHandle(ref, () => ({ restore: (d: { text: string }) => put(d.text) }))
    return <div>{bar}<input aria-label={placeholder} value={text} onChange={(e) => put(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (onSubmit({ text, files: [] }), put(""))} /></div>
  }
}))

import { agent, approval, Shell } from "../../shell/test-support"
import { Conversation } from "./conversation"
import DeskScreen from "./index"

setLocale("en")
const number = (id: string, name: string) => ({ id, name, phone: "5511900000000", state: "connected", problem: null, qr: null, dailyMessages: 50, dailyContacts: 5, pauseMinutes: 60, messagesToday: 0, contactsToday: 0, createdAt: 1 }) as WhatsAppNumber
const conversation = (id: string, over: Partial<WhatsAppConversation> = {}): WhatsAppConversation => ({ id, name: `${id} Silva`, phone: "5511987654321", lastAt: 5, agentId: "a1", chatId: `chat-${id}`, alone: false, pausedUntil: null, last: null, unread: 0, ...over })
const message = (id: string, from: WhatsAppMessage["from"], over: Partial<WhatsAppMessage> = {}): WhatsAppMessage => ({ id, from, agentId: from === "agent" ? "a1" : null, approved: false, kind: "text", text: id, at: 1, state: from === "contact" ? "received" : "read", hearing: null, ...over })

const numbers = [number("n1", "Shop"), number("n2", "Help")]
const open = (over: Record<string, unknown> = {}, at = "/Marta") =>
  render(
    <Shell at={at} data={{ agents: [agent("a1", "Bia")], desk: { asked: true, available: true, numbers, conversationOf: new Map() }, ...over }}>
      <DeskScreen />
    </Shell>
  )
beforeEach(() => {
  localStorage.clear()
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
  expect(within(talk).getAllByText("Only you and Bia")).toHaveLength(2) // the note, and the box
  await waitFor(() => expect(engine.whatsapp.seen).toHaveBeenCalledWith("Marta"))
})

test("the box opens on the agent, words for it never go to the contact, and each keeps its draft", async () => {
  open()
  fireEvent.click(await screen.findByRole("button", { name: "Answer Marta" }))
  fireEvent.change(await screen.findByLabelText("Write to Marta"), { target: { value: "Hello Marta" } })
  fireEvent.click(screen.getByRole("button", { name: "Give back to Bia" }))
  const note = screen.getByLabelText("Guide Bia on this conversation") as HTMLInputElement
  expect(note.value).toBe("")
  fireEvent.change(note, { target: { value: "Offer 10%" } })
  fireEvent.keyDown(note, { key: "Enter" })
  await waitFor(() => expect(engine.chats.send).toHaveBeenCalledWith("chat-Marta", { text: "Offer 10%" }))
  expect(engine.whatsapp.write).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole("button", { name: "Answer Marta" }))
  const back = await screen.findByLabelText("Write to Marta") as HTMLInputElement
  expect(back.value).toBe("Hello Marta")
  fireEvent.keyDown(back, { key: "Enter" })
  await waitFor(() => expect(engine.whatsapp.write).toHaveBeenCalledWith("Marta", "Hello Marta"))
})

test("a note that didn't go returns to the agent's box, never to the contact's", async () => {
  let fail = (_: Error) => {}
  engine.chats.send.mockReturnValue(new Promise((_, no) => { fail = no }))
  open()
  const note = await screen.findByLabelText("Guide Bia on this conversation")
  fireEvent.change(note, { target: { value: "She pays late" } })
  fireEvent.keyDown(note, { key: "Enter" })
  fireEvent.click(screen.getByRole("button", { name: "Answer Marta" }))
  await screen.findByLabelText("Write to Marta")
  await act(async () => fail(new Error("offline")))
  expect((screen.getByLabelText("Write to Marta") as HTMLInputElement).value).toBe("")
  fireEvent.click(screen.getByRole("button", { name: "Give back to Bia" }))
  expect((screen.getByLabelText("Guide Bia on this conversation") as HTMLInputElement).value).toBe("She pays late")
})

test("the list opens on its latest conversation", async () => {
  render(
    <Shell at="/desk" data={{ agents: [agent("a1", "Bia")], desk: { asked: true, available: true, numbers, conversationOf: new Map() } }}>
      <Routes><Route path="desk/*" element={<DeskScreen />} /></Routes>
    </Shell>
  )
  expect(await screen.findByRole("region", { name: "Caio Silva" })).toBeTruthy()
})

test("a note while the agent's message waits is the no to it, with what to change", async () => {
  open({ needsYou: [approval("ask", { chatId: "chat-Marta", turnId: "t1", actionHash: "h" })] })
  const note = await screen.findByLabelText("Tell Bia what to change")
  fireEvent.change(note, { target: { value: "Say 20" } })
  fireEvent.keyDown(note, { key: "Enter" })
  await waitFor(() => expect(engine.approvals.decide).toHaveBeenCalledWith("ask", "denied", "Say 20", "h"))
  expect(engine.chats.send).not.toHaveBeenCalled()
})

test("the box is the contact's only once the agent stopped, and the agent's at once", async () => {
  let stopped = () => {}
  engine.whatsapp.takeOver.mockReturnValue(new Promise<void>((yes) => { stopped = yes }))
  engine.whatsapp.handBack.mockReturnValue(new Promise(() => {}))
  open()
  fireEvent.click(await screen.findByRole("button", { name: "Answer Marta" }))
  expect(engine.whatsapp.takeOver).toHaveBeenCalledWith("Marta")
  expect(screen.queryByLabelText("Write to Marta")).toBeNull()
  await act(async () => stopped())
  expect(screen.getByLabelText("Write to Marta")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Give back to Bia" }))
  expect(screen.queryByLabelText("Write to Marta")).toBeNull()
})

const at = (pausedUntil: number | null) => (
  <Shell at="/Marta" data={{ agents: [agent("a1", "Bia")] }}>
    <Conversation conversation={conversation("Marta", { pausedUntil })} number={number("n1", "Shop")} onChanged={() => {}} />
  </Shell>
)
test("an answer from the phone doesn't turn a note being written into a message to the contact", async () => {
  const { rerender } = render(at(null))
  fireEvent.change(await screen.findByLabelText("Guide Bia on this conversation"), { target: { value: "She pays late" } })
  rerender(at(Date.now() + 60_000))
  expect(screen.getByText(/Bia is stopped here/)).toBeTruthy()
  expect((screen.getByLabelText("Guide Bia on this conversation") as HTMLInputElement).value).toBe("She pays late")
})

test("a conversation the person is answering opens on the contact, and can be given back", async () => {
  render(at(Date.now() + 60_000))
  expect(screen.getByLabelText("Write to Marta")).toBeTruthy()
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

test("a voice message shows its words as automatic text; one still to be heard can be, with a voice model to download when there is none", async () => {
  const model = (id: string, more = {}) => ({ id, sizeMb: 100, installed: false, downloading: false, ...more })
  engine.whatsapp.messages.mockResolvedValue([message("v1", "contact", { kind: "voice", text: "Do you open on Sunday?" }), message("v2", "contact", { kind: "voice", text: "", hearing: "now" }), message("v3", "contact", { kind: "voice", text: "" })])
  engine.meetings.dictation.mockResolvedValue({ ready: false, canDownload: true, models: [model("parakeet-v3"), model("whisper-base")] })
  open()
  expect(await screen.findByText("Do you open on Sunday?")).toBeTruthy()
  expect(screen.getByText("automatic text")).toBeTruthy()
  expect(screen.getByText("Turning into text…")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Turn into text" }))
  expect(await screen.findAllByRole("menuitem")).toHaveLength(2)
  expect(engine.whatsapp.hear).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" })
  engine.meetings.dictation.mockResolvedValue({ ready: true, canDownload: true, models: [model("parakeet-v3", { installed: true })] })
  engine.whatsapp.messages.mockResolvedValue([message("v3", "contact", { kind: "voice", text: "", hearing: "failed" })])
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
  fireEvent.click(screen.getByRole("button", { name: "Turn into text" }))
  await waitFor(() => expect(engine.whatsapp.hear).toHaveBeenCalledWith("Marta", "v3"))
  expect(await screen.findByText("It couldn't be turned into text.")).toBeTruthy()
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy()
})
