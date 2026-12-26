// The message an answer is about: who wrote it and its first words, in the bubble that answers and over the message box.
import { CornerUpLeft } from "@zorel/icons"
import { cx } from "@zorel/ui"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import { isFrom, type Quote } from "../model/quote"
import type { Message } from "../types"
import { chatIconButton } from "../ui"
import { BARE } from "./parts"

export function QuoteText({ quote }: { quote: Quote }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col border-l-2 border-current pl-2.5 text-left text-small leading-small">
      {quote.who ? <strong className="truncate font-semibold">{quote.who}</strong> : null}
      <span className="line-clamp-2 opacity-85">{quote.text}</span>
    </span>
  )
}

/** The quote of a sent message; pressing it goes to the message, when this chat has it loaded. */
export function QuoteCard({ quote, messageId, className }: { quote: Quote; messageId: string; className?: string }) {
  const { chat, actions } = useChatCtx()
  const earlier = chat.messages.slice(0, Math.max(0, chat.messages.findIndex((x) => x.id === messageId)))
  const original = earlier.findLast((x) => isFrom(quote, x.text))
  const look = cx("mb-2 flex w-full rounded-item px-2.5 py-1.5", className)
  return original ? (
    <button type="button" className={cx(BARE, look)} title={m("goToQuoted")} onClick={() => actions.showMessage(original.id)}>
      <QuoteText quote={quote} />
    </button>
  ) : (
    <div className={look}><QuoteText quote={quote} /></div>
  )
}

export function ReplyButton({ message }: { message: Message }) {
  const { actions } = useChatCtx()
  return (
    <button type="button" className={chatIconButton} aria-label={m("reply")} title={m("reply")} onClick={() => actions.reply(message)}>
      <CornerUpLeft size={16} aria-hidden />
    </button>
  )
}
