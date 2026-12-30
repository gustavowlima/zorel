// A question the agent asked and what the person answered, once answered: one quiet line (the question and the answer, or that
// it was skipped) that opens to its options with the one chosen, or the answer typed. Built from the reply's step by `askedOf`,
// so live and saved read the same, also after a reload. A long text opens with "Show all".
import { t } from "@zorel/i18n"
import { Check } from "@zorel/icons"
import { cx } from "@zorel/ui"
import { optionsOf } from "../../../shell/rules"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import type { Asked } from "../model/rules"
import { LINK } from "./parts"
import { AnsweredLine } from "./request-card"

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
export function AskedCard({ asked }: { asked: Asked }) {
  const { receipts } = useChatCtx().chat
  const request = receipts.find((r) => r.approval.stepId === asked.id)?.approval // while the reply runs, the options are in the request
  const options = asked.options.length === 0 && request ? optionsOf(request) : asked.options
  const summary = (
    <>
      <span className="min-w-0 truncate">{asked.question}</span>
      <span className={cx("min-w-0 max-w-1/2 truncate", asked.answer ? "text-fg" : "text-fg-muted")}>{asked.answer || t("question.skipped")}</span>
    </>
  )
  return (
    <fieldset aria-label={t("question.asked")} className="m-0 min-w-0 border-0 p-0">
      <AnsweredLine lineKey={`${asked.id}-asked`} summary={summary}>
        <p className="m-0 text-fg wrap-anywhere"><Clamped id={`${asked.id}-q`} text={asked.question} /></p>
        {options.length > 0 ? (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {options.map((o) => (
              <li key={o} aria-current={o === asked.answer || undefined} className={cx("flex items-start gap-2 wrap-anywhere", o === asked.answer ? "text-fg" : "text-fg-muted")}>
                <span className="mt-0.25 inline-flex size-4 flex-none items-center justify-center" aria-hidden>{o === asked.answer ? <Check size={16} /> : <span className="size-1 rounded-full bg-current" />}</span>
                {o}
              </li>
            ))}
          </ul>
        ) : null}
        {asked.answer && !options.includes(asked.answer) ? (
          <div className="flex flex-col gap-0.5 rounded-control bg-field px-3 py-2 text-fg wrap-anywhere">
            <span className="text-fg-muted">{m("yourAnswer")}</span>
            <Clamped id={`${asked.id}-a`} text={asked.answer} />
          </div>
        ) : null}
      </AnsweredLine>
    </fieldset>
  )
}
