// Your message: a bubble on the right (16 on three corners, 4 at the tail); copy, time and "Edit from here" show on hover
// or focus. Not while a reply runs: the engine cannot go back under a live turn. In a shared channel, someone else's
// message is a byline (their initials in a round avatar, their name, the time) over the text on the left, behind a thin rule.
import { readQuote } from "@zorel/client"
import { formatTime, t } from "@zorel/i18n"
import { Check, Copy, Pencil } from "@zorel/icons"
import { cx } from "@zorel/ui"
import { usePhone } from "../../../shell/phone-nav"
import { useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import { foreignAuthor, initials } from "../people"
import type { Message } from "../types"
import { chatIconButton } from "../ui"
import { Attachments } from "./attachments"
import { ROW_ACTIONS } from "./parts"
import { QuoteCard, ReplyButton } from "./quote-card"

/** A person's round avatar: their initials (a person never gets an agent's face). */
function Avatar({ name }: { name: string }) {
  return <span className="inline-flex size-6.5 flex-none items-center justify-center rounded-full bg-bg-control-hover text-small font-semibold text-fg" data-avatar aria-hidden>{initials(name)}</span>
}

function ForeignMessage({ message, name }: { message: Message; name: string }) {
  const phone = usePhone()
  const { quote, text } = readQuote(message.text)
  return (
    <div className="group/row flex flex-col gap-1.5" tabIndex={phone ? -1 : undefined}>
      <div className="flex items-center gap-2">
        <Avatar name={name} />
        <strong className="font-medium">{name}</strong>
        <span className="text-small leading-small text-fg-dim">{formatTime(message.at)}</span>
        <span className={cx(ROW_ACTIONS, "mb-0")}><ReplyButton message={message} /></span>
      </div>
      <div className="flex gap-3">
        <span className="w-0.5 flex-none rounded-full bg-border-strong" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          {quote ? <QuoteCard quote={quote} messageId={message.id} className="mb-0 bg-surface" /> : null}
          <Markdown text={text} />
          <Attachments attachments={message.attachments} />
        </div>
      </div>
    </div>
  )
}

export function UserMessage({ message }: { message: Message }) {
  const ctx = useChatCtx()
  const phone = usePhone()
  const author = foreignAuthor(message, ctx.record, ctx.me, ctx.people)
  if (author !== undefined) return <ForeignMessage message={message} name={author} />
  const copied = ctx.copied === message.id
  const { quote, text } = readQuote(message.text)
  return (
    <div className="group/row flex flex-col items-end gap-0.5" tabIndex={phone ? -1 : undefined}>
      <div className="max-w-[min(calc(var(--spacing)*170),80%)] rounded-bubble rounded-br-[4px] bg-accent px-3.5 py-2.5 text-body leading-body text-on-accent [&_a]:text-inherit [&_code]:text-inherit [&_[data-mention]]:bg-black/20 [&_[data-mention]]:text-inherit" data-bubble>
        {quote ? <QuoteCard quote={quote} messageId={message.id} className="bg-on-accent/12" /> : null}
        <Markdown text={text} />
      </div>
      <Attachments attachments={message.attachments} />
      <div className={ROW_ACTIONS}>
        <span className="text-small leading-small text-fg-dim">{formatTime(message.at)}</span>
        <ReplyButton message={message} />
        <button type="button" className={chatIconButton} aria-label={copied ? t("common.copied") : t("common.copy")} onClick={() => ctx.actions.copy(message.id, message.text)}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        </button>
        {!ctx.busy ? (
          <button type="button" className={chatIconButton} aria-label={t("chat.editFromHere")} onClick={() => ctx.actions.askRewind(message.id, message.at)}>
            <Pencil size={16} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  )
}
