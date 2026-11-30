// Your message: a bubble on the right (16 on three corners, 4 at the tail); copy, time and "Edit from here" show on hover
// or focus. Not while a reply runs: the engine cannot go back under a live turn. In a shared channel, someone else's
// message is a byline (their initials in a round avatar, their name, the time) over the text on the left, behind a thin rule.
import { formatTime, t } from "@zorel/i18n"
import { Check, Copy, Pencil } from "lucide-react"
import { useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { foreignAuthor, initials } from "../people"
import type { Message } from "../types"
import { Attachments } from "./attachments"

/** A person's round avatar: their initials (a person never gets an agent's face). */
function Avatar({ name }: { name: string }) {
  return <span className="chat-avatar" aria-hidden>{initials(name)}</span>
}

function ForeignMessage({ message, name }: { message: Message; name: string }) {
  return (
    <div className="chat-foreign">
      <div className="chat-byline">
        <Avatar name={name} />
        <strong>{name}</strong>
        <span className="chat-tone-dim chat-small">{formatTime(message.at)}</span>
      </div>
      <div className="chat-foreign-body">
        <span className="chat-foreign-rule" aria-hidden />
        <div className="chat-foreign-text">
          <Markdown text={message.text} />
          <Attachments attachments={message.attachments} />
        </div>
      </div>
    </div>
  )
}

export function UserMessage({ message }: { message: Message }) {
  const ctx = useChatCtx()
  const author = foreignAuthor(message, ctx.record, ctx.me, ctx.people)
  if (author !== undefined) return <ForeignMessage message={message} name={author} />
  const copied = ctx.copied === message.id
  return (
    <div className="chat-user">
      <div className="chat-bubble">
        <Markdown text={message.text} />
      </div>
      <Attachments attachments={message.attachments} />
      <div className="chat-hover-actions">
        <span className="chat-tone-dim chat-small">{formatTime(message.at)}</span>
        <button type="button" className="chat-icon-button" aria-label={copied ? t("common.copied") : t("common.copy")} onClick={() => ctx.actions.copy(message.id, message.text)}>
          {copied ? <Check size={13} strokeWidth={1.6} aria-hidden /> : <Copy size={13} strokeWidth={1.6} aria-hidden />}
        </button>
        {!ctx.busy ? (
          <button type="button" className="chat-icon-button" aria-label={t("chat.editFromHere")} onClick={() => ctx.actions.askRewind(message.id, message.at)}>
            <Pencil size={13} strokeWidth={1.6} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  )
}
