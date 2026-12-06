// A question the agent asked and what the person answered: part of the conversation, kept in the reply where it was
// asked (a skipped one, or one nobody answered in time, says "Skipped"). Built from the reply's step by `askedOf`, so
// live and saved read the same, also after a reload. A long text shows a few lines and "Show all".
import { t } from "@zorel/i18n"
import { CircleHelp } from "lucide-react"
import { useChatCtx } from "../chat-context"
import type { Asked } from "../model/rules"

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
    <span className="chat-asked-clamp">
      <span data-clamped={long && !open ? "" : undefined}>{text}</span>
      {long ? (
        <button type="button" className="chat-link chat-asked-more" aria-expanded={open} onClick={() => ctx.actions.toggle(key)}>
          {open ? t("activity.showLess") : t("activity.showAll")}
        </button>
      ) : null}
    </span>
  )
}

/** A group, not a landmark: a thread can hold many of these. */
export function AskedCard({ asked }: { asked: Asked }) {
  return (
    <div className="chat-asked" role="group" aria-label={t("question.asked")}>
      <CircleHelp size={14} strokeWidth={1.6} className="chat-asked-mark" aria-hidden />
      <div className="chat-asked-body">
        <p className="chat-asked-question"><Clamped id={`${asked.id}-q`} text={asked.question} /></p>
        {asked.answer ? (
          <p className="chat-asked-answer"><span>{t("question.answer")}</span><Clamped id={`${asked.id}-a`} text={asked.answer} /></p>
        ) : (
          <p className="chat-asked-answer chat-tone-muted">{t("question.skipped")}</p>
        )}
      </div>
    </div>
  )
}
