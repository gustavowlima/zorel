// A question the agent asked and what the person answered: part of the conversation, kept in the reply where it was
// asked (a skipped one, or one nobody answered in time, says "Skipped"). Built from the reply's step by `askedOf`, so
// live and saved read the same, also after a reload. A long text shows a few lines and "Show all".
import { t } from "@zorel/i18n"
import { Help } from "@zorel/icons"
import { useChatCtx } from "../chat-context"
import type { Asked } from "../model/rules"
import { LINK, RowCard } from "./parts"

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
  return (
    <RowCard surface className="flex w-full max-w-130 items-start gap-2.5 self-start px-3.5 py-2.5" role="group" aria-label={t("question.asked")}>
      <Help size={16} className="mt-0.75 flex-none text-fg-muted" aria-hidden />
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="m-0 font-medium text-fg wrap-anywhere"><Clamped id={`${asked.id}-q`} text={asked.question} /></p>
        {asked.answer ? (
          <p className="m-0 flex items-baseline gap-2 text-fg-secondary wrap-anywhere"><span className="flex-none text-small text-fg-muted">{t("question.answer")}</span><Clamped id={`${asked.id}-a`} text={asked.answer} /></p>
        ) : (
          <p className="m-0 flex items-baseline gap-2 text-fg-muted wrap-anywhere">{t("question.skipped")}</p>
        )}
      </div>
    </RowCard>
  )
}
