// The message box of a customer's conversation, with who the words go to above the text: the contact, by WhatsApp and in the person's
// name, or the agent alone. Each keeps its own draft, so words meant for the agent never wait in the contact's box.
import type { WhatsAppConversation } from "@zorel/client"
import { Segmented } from "@zorel/ui"
import { useRef, useState } from "react"
import { engine } from "../../engine"
import { MessageBox, type Draft, type MessageBoxHandle } from "../chat/composer/message-box"
import { m } from "./messages"
import { shortName } from "./rules"

type To = "contact" | "agent"

export function ReplyBox({ conversation: c, name, agent, offline, asking, onGuide, onSent }: { conversation: WhatsAppConversation; name: string; agent: string; offline: boolean; asking: boolean; onGuide: (text: string) => Promise<unknown>; onSent: () => void }) {
  const [to, setTo] = useState<To>("contact")
  const drafts = useRef<Record<To, string>>({ contact: "", agent: "" })
  const box = useRef<MessageBoxHandle>(null)
  const who = shortName(name)
  const send = (draft: Draft) => {
    const failed = (e: unknown) => {
      console.warn("the message was not sent", e)
      // The person may be writing to the other one by now: the words wait in the box they were for.
      drafts.current[to] = draft.text
      box.current?.restore(draft, m("couldnt"))
    }
    void (to === "contact" ? engine.whatsapp.write(c.id, draft.text) : onGuide(draft.text)).then(onSent, failed)
  }
  return (
    <MessageBox
      key={to}
      ref={box}
      textOnly
      placeholder={to === "contact" ? m("writeTo", { name: who }) : m(asking ? "guideChange" : "guide", { agent })}
      initialText={drafts.current[to]}
      onTextChange={(text) => { drafts.current[to] = text }}
      blocked={() => (to === "contact" && offline ? m("offlineWhy") : null)}
      onSubmit={send}
      autoFocus
      bar={
        c.chatId ? (
          <Segmented label={m("destination")} value={to} onChange={(id) => setTo(id as To)} options={[{ id: "contact", label: m("to", { name: who }) }, { id: "agent", label: m("to", { name: agent }) }]} />
        ) : undefined
      }
    />
  )
}
