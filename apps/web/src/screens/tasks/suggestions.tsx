// "Based on your activity": one row per suggestion (a calendar mark for a meeting's, the title, where it came from and
// why), Hide and Start. Shown in the Suggestions tab. A suggestion past its expiry is hidden on render; no timer.
import { t } from "@zorel/i18n"
import { Button, ListGroup, listRowsStyles } from "@zorel/ui"
import { Calendar } from "@zorel/icons"
import { LogoTile } from "../../components/logo-tile"
import { clock } from "../agenda/format"
import { CALENDAR_KINDS, minutesLeft, suggestionExpired } from "./rules"
import { ROW, ROW_MAIN, RowText } from "./task-row"
import type { Suggestion } from "./types"

/** A suggestion's source, where the face would be. */
const MARK = "inline-flex size-8 flex-none items-center justify-center rounded-item text-small font-semibold text-fg-muted"

/** "Google Calendar · detail", then how long it stays: "disappears in 12 min" under an hour, "until 14:00" otherwise. */
function suggestionDetail(s: Suggestion, now: number): string {
  const parts = [s.connector]
  if (s.detail !== "") parts.push(s.detail)
  if (s.expiresAt != null) {
    const minutes = minutesLeft(s.expiresAt, now)
    parts.push(minutes < 60 ? t("tasks.suggestSoon", { minutes }) : t("tasks.suggestUntil", { time: clock(s.expiresAt) }))
  }
  return parts.join(" · ")
}

interface SuggestionsProps {
  suggestions: readonly Suggestion[]
  failed: boolean
  onStart: (id: string) => void
  onHide: (id: string) => void
  now?: number
}

export function Suggestions({ suggestions, failed, onStart, onHide, now = Date.now() }: SuggestionsProps) {
  const live = suggestions.filter((s) => !suggestionExpired(s, now))
  if (live.length === 0) return null
  return (
    <ListGroup title={t("tasks.suggestions")} count={live.length} note={t("tasks.suggestionsNote")}>
      <ul className={listRowsStyles}>
        {live.map((s) => (
          <li key={s.id} className={ROW} data-testid={`suggestion-${s.id}`}>
            <span className={ROW_MAIN}>
              {CALENDAR_KINDS.has(s.kind ?? "") ? (
                <span className={MARK} aria-hidden><Calendar size={16} /></span>
              ) : (
                <LogoTile kind="connectors" name={s.connector} className={MARK} />
              )}
              <RowText title={s.title} meta={suggestionDetail(s, now)} />
            </span>
            <span className="flex flex-none items-center gap-2 phone:basis-full phone:pb-3 phone:pl-11.5">
              <Button size="sm" className="phone:h-11" onPress={() => onHide(s.id)}>
                {t("tasks.suggestHide")}
              </Button>
              <Button size="sm" className="phone:h-11" onPress={() => onStart(s.id)}>
                {t("tasks.suggestStart")}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {failed && (
        <p className="m-0 text-small text-danger" role="alert">
          {t("tasks.suggestFailed")}
        </p>
      )}
    </ListGroup>
  )
}
