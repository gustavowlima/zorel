// What an approval decided, shown in the timeline where it happened (the web's ReceiptCard): its outcome and what it was
// (or what you said), a line that opens to the command it ran (with Copy), the folder and any other arguments.
import { t, type MessageKey } from "@zorel/i18n"
import { ChevronDown, ChevronUp, CircleCheck, CircleX, Clock, Copy, Check } from "lucide-react"
import { useChatCtx } from "../chat-context"
import { commandOf, extraArgs, receiptTitle } from "../model/rules"
import type { Receipt } from "../types"
import { Collapse } from "@zorel/ui"

const WORD: Record<string, MessageKey> = {
  "question.true": "question.answered",
  "question.false": "question.skipped",
  "approval.true": "approval.approved",
  "approval.false": "approval.denied"
}

export function ReceiptLine({ receipt }: { receipt: Receipt }) {
  const ctx = useChatCtx()
  const { approval: a, outcome, reason } = receipt
  const question = a.kind === "question"
  const ok = outcome === "approved" || outcome === "always"
  const word = t(outcome === "expired" ? "approval.expired" : WORD[`${question ? "question" : "approval"}.${ok}`]!)
  const Mark = outcome === "expired" ? Clock : ok ? CircleCheck : CircleX
  const summary = receiptTitle(a)
  const command = question ? "" : commandOf(a.tool, a.args)
  const extra = question ? undefined : extraArgs(a.tool, a.args, command)
  const key = `receipt-${a.id}`
  const open = ctx.open.has(key)
  const toCopy = command === a.tool ? (extra ?? "") : command
  const copied = ctx.copied === key
  return (
    <div className="chat-receipt">
      <button type="button" className="chat-receipt-head" aria-expanded={open} onClick={() => ctx.actions.toggle(key)}>
        <Mark size={13} strokeWidth={1.6} className={ok ? "chat-tone-success" : "chat-tone-muted"} aria-hidden />
        <span className="chat-receipt-word">{word}</span>
        <span className="chat-receipt-summary">{reason ? `“${reason}”` : summary}</span>
        {open ? <ChevronUp size={13} strokeWidth={1.6} aria-hidden /> : <ChevronDown size={13} strokeWidth={1.6} aria-hidden />}
      </button>
      <Collapse open={open}>
        <div className="chat-receipt-body chat-enter">
          {question || !summary.includes(command) ? <p>{summary}</p> : null}
          {command ? (
            <div className="chat-receipt-command">
              <code>{command}</code>
              <button type="button" className="chat-icon-button" aria-label={copied ? t("common.copied") : t("common.copy")} onClick={() => ctx.actions.copy(key, toCopy)}>
                {copied ? <Check size={13} strokeWidth={1.6} aria-hidden /> : <Copy size={13} strokeWidth={1.6} aria-hidden />}
              </button>
            </div>
          ) : null}
          {a.cwd ? <p className="chat-tone-muted">{t("approval.folder", { path: a.cwd })}</p> : null}
          {extra ? (
            <div>
              <p className="chat-tone-muted">{t("approval.details")}</p>
              <pre className="chat-codebox" data-tone="muted">{extra}</pre>
            </div>
          ) : null}
        </div>
      </Collapse>
    </div>
  )
}
