// What an approval decided, shown in the timeline where it happened (the web's ReceiptCard): its outcome and what it was, a line that opens to
// the command it ran (with Copy), the folder and any other arguments. A question's answer is not a receipt: see asked-card.tsx.
import { t, type MessageKey } from "@zorel/i18n"
import { ChevronDown, ChevronUp, Success, ErrorIcon, Clock, Copy, Check } from "@zorel/icons"
import { useChatCtx } from "../chat-context"
import { commandOf, extraArgs, receiptTitle } from "../model/rules"
import type { Receipt } from "../types"
import { Collapse, cx } from "@zorel/ui"
import { chatIconButton } from "../ui"
import { BARE, CodeBox, ENTER, MONO, RowCard } from "./parts"

const WORD: Record<string, MessageKey> = {
  "approval.true": "approval.approved",
  "approval.false": "approval.denied"
}

export function ReceiptLine({ receipt }: { receipt: Receipt }) {
  const ctx = useChatCtx()
  const { approval: a, outcome, reason } = receipt
  const ok = outcome === "approved" || outcome === "always"
  const word = t(outcome === "expired" ? "approval.expired" : WORD[`approval.${ok}`]!)
  const Mark = outcome === "expired" ? Clock : ok ? Success : ErrorIcon
  const summary = receiptTitle(a)
  const command = commandOf(a.tool, a.args)
  const extra = extraArgs(a.tool, a.args, command)
  const key = `receipt-${a.id}`
  const open = ctx.open.has(key)
  const toCopy = command === a.tool ? (extra ?? "") : command
  const copied = ctx.copied === key
  return (
    <div className="flex max-w-130 flex-col gap-1">
      <button type="button" className={cx(BARE, "flex min-h-(--control-h-sm) items-center gap-2 rounded-control-sm px-2 text-fg-muted hover:bg-hover")} aria-expanded={open} onClick={() => ctx.actions.toggle(key)}>
        <Mark size={13} className={ok ? "text-success" : "text-fg-muted"} aria-hidden />
        <span className="text-fg-secondary">{word}</span>
        <span className="min-w-0 flex-1 truncate">{reason ? `“${reason}”` : summary}</span>
        {open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
      </button>
      <Collapse open={open}>
        <RowCard className={cx("flex flex-col gap-2 bg-code px-3 py-2.5", ENTER)}>
          {!summary.includes(command) ? <p className="m-0">{summary}</p> : null}
          {command ? (
            <div className="flex items-start gap-2">
              <code className={cx("min-w-0 flex-1 text-fg-secondary wrap-anywhere", MONO)}>{command}</code>
              <button type="button" className={chatIconButton} aria-label={copied ? t("common.copied") : t("common.copy")} onClick={() => ctx.actions.copy(key, toCopy)}>
                {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
              </button>
            </div>
          ) : null}
          {a.cwd ? <p className="m-0 text-fg-muted">{t("approval.folder", { path: a.cwd })}</p> : null}
          {extra ? (
            <div>
              <p className="m-0 text-fg-muted">{t("approval.details")}</p>
              <CodeBox text={extra} tone="muted" />
            </div>
          ) : null}
        </RowCard>
      </Collapse>
    </div>
  )
}
