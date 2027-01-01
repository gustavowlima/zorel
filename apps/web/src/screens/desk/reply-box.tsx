// The message box of a customer's conversation. While the agent answers, it is the person's private line to the agent, drawn as the notes
// are; writing to the contact takes answering them first. Never a choice of two beside the text: words meant for the agent would reach the
// contact. Each side keeps its own draft, also between visits, and words that didn't go return to the box they were for.
import type { WhatsAppConversation } from "@zorel/client"
import { Lock } from "@zorel/icons"
import { Button } from "@zorel/ui"
import { useEffect, useRef } from "react"
import { engine } from "../../engine"
import { holdDraft, onRecover, readDraft, recover } from "../chat/composer/drafts"
import { MessageBox, type Draft, type MessageBoxHandle } from "../chat/composer/message-box"
import { ChannelMark } from "./bubble"
import { m } from "./messages"
import { shortName } from "./rules"

export type To = "contact" | "agent"
const draftKey = (id: string, to: To) => `desk.${id}.${to}`

/** Whose box a conversation opens with: the contact's only if the person is answering them, or left words for them. */
export const opensTo = (c: WhatsAppConversation, paused: boolean): To => (paused || readDraft(draftKey(c.id, "contact")) ? "contact" : "agent")

export function ReplyBox({ conversation: c, to, name, agent, offline, asking, onTurn, onGuide, onSent }: { conversation: WhatsAppConversation; to: To; name: string; agent: string; offline: boolean; asking: boolean; /** Absent while the agent has no chat to be told anything in. */ onTurn: ((to: To) => void) | undefined; onGuide: (text: string) => Promise<unknown>; onSent: () => void }) {
  const box = useRef<MessageBoxHandle>(null)
  const who = shortName(name)
  const key = draftKey(c.id, to)
  const own = to === "agent"
  useEffect(() => onRecover(key, (draft, why) => box.current?.restore(draft, why)), [key])
  const send = (draft: Draft) =>
    void (own ? onGuide(draft.text) : engine.whatsapp.write(c.id, draft.text)).then(onSent, (e: unknown) => {
      console.warn("the message was not sent", e)
      recover(key, draft, m("couldnt"))
    })
  return (
    <MessageBox
      key={to}
      ref={box}
      textOnly
      aside={own}
      placeholder={own ? m(asking ? "guideChange" : "guide", { agent }) : m("writeTo", { name: who })}
      initialText={readDraft(key)}
      onDraftChange={(draft) => holdDraft(key, draft)}
      blocked={() => (!own && offline ? m("offlineWhy") : null)}
      onSubmit={send}
      autoFocus
      bar={
        <>
          <span className="flex min-w-0 flex-1 items-center gap-1.5 pl-1.5 text-small text-fg-secondary">
            {own ? <Lock size={14} aria-hidden className="flex-none" /> : <ChannelMark size={14} />}
            <span className="truncate">{own ? m("privateTo", { agent }) : m("to", { name: who })}</span>
          </span>
          {onTurn && <Button size="sm" onPress={() => onTurn(own ? "contact" : "agent")}>{own ? m("answer", { name: who }) : m("handBack", { agent })}</Button>}
        </>
      }
    />
  )
}
