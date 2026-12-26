// A question the agent asked and what the person answered: the card it was asked in (`RequestFrame`), quieter, with its options
// and the one chosen (or the answer typed) in place of the fields; a skipped one, or one nobody answered in time, says so. Built
// from the reply's step by `askedOf`, so live and saved read the same, also after a reload. A long text opens with "Show all".
import { t } from "@zorel/i18n"
import { Check, Clock, Success } from "@zorel/icons"
import { cx } from "@zorel/ui"
import { optionsOf } from "../../../shell/rules"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import type { Asked } from "../model/rules"
import { LINK } from "./parts"
import { ANSWER, RequestFrame } from "./request-frame"

/** Beyond this many characters (or lines) a text is clamped until opened. */
const CLAMP_CHARS = 280
const CLAMP_LINES = 5

/** A text that shows a few lines and opens to all of it; whether it is open lives in the chat (the row unmounts when it scrolls away). */
function Clamped({ id, text }: { id: string; text: string }) {
  const ctx = useChatCtx()
  const key = `${id}#all`
  const long = text.length > CLAMP_CHARS || text.split("\n").length > CLAMP_LINES
  const open = ctx.open.has(key)
  return (
    <span className="flex min-w-0 flex-col items-start">
      <span className="data-[clamped]:line-clamp-5" data-clamped={long && !open ? "" : undefined}>{text}</span>
      {long ? (
        <button type="button" className={LINK} aria-expanded={open} onClick={() => ctx.actions.toggle(key)}>
          {open ? t("activity.showLess") : t("activity.showAll")}
        </button>
      ) : null}
    </span>
  )
}

/** A group, not a landmark: a thread can hold many of these. */
export function AskedCard({ asked, agentId }: { asked: Asked; agentId: string | null }) {
  const { receipts } = useChatCtx().chat
  const request = receipts.find((r) => r.approval.stepId === asked.id)?.approval // while the reply runs, the options are in the request
  const options = asked.options.length === 0 && request ? optionsOf(request) : asked.options
  return (
    <RequestFrame look="answered" agentId={agentId} doing={m("askedQuestion")} label={t("question.asked")}>
      <RequestFrame.Body look="answered">
        <p className="m-0 font-medium text-fg-secondary wrap-anywhere"><Clamped id={`${asked.id}-q`} text={asked.question} /></p>
        {options.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-body-sm">
            {options.map((o) => (
              <li key={o} aria-current={o === asked.answer || undefined} className={cx("flex items-start gap-2 wrap-anywhere", o === asked.answer ? "text-fg" : "text-fg-dim")}>
                <span className="mt-0.75 inline-flex size-4 flex-none items-center justify-center" aria-hidden>{o === asked.answer ? <Check size={16} /> : <span className="size-1 rounded-full bg-current" />}</span>
                {o}
              </li>
            ))}
          </ul>
        ) : null}
        {asked.answer && !options.includes(asked.answer) ? (
          <div className="flex flex-col gap-0.5 rounded-block bg-code px-3 py-2 text-body-sm text-fg wrap-anywhere">
            <span className="text-small text-fg-muted">{m("yourAnswer")}</span>
            <Clamped id={`${asked.id}-a`} text={asked.answer} />
          </div>
        ) : null}
      </RequestFrame.Body>
      <div className={ANSWER}>
        {asked.answer ? <Success size={16} className="flex-none text-success" aria-hidden /> : <Clock size={16} className="flex-none text-fg-dim" aria-hidden />}
        <span className={asked.answer ? "text-fg-secondary" : "text-fg-muted"}>{asked.answer ? m("answered") : t("question.skipped")}</span>
      </div>
    </RequestFrame>
  )
}
