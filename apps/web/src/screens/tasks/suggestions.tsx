// "Based on your activity": one row per suggestion (a calendar mark for a meeting's, the title, where it came from and
// why), Hide and Start. Only on Today. A suggestion past its expiry is hidden on render; no timer.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { Calendar } from "lucide-react"
import { LogoTile } from "../../components/logo-tile"
import { clock } from "../agenda/format"
import { CALENDAR_KINDS, minutesLeft, suggestionExpired } from "./rules"
import { Group } from "./task-row"
import type { Suggestion } from "./types"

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
    <Group title={t("tasks.suggestions")} count={live.length} note={t("tasks.suggestionsNote")}>
      <ul className="task-rows">
        {live.map((s) => (
          <li key={s.id} className="task-row" data-testid={`suggestion-${s.id}`}>
            <span className="task-row-main task-suggest-main">
              {CALENDAR_KINDS.has(s.kind ?? "") ? (
                <span className="task-mark" aria-hidden><Calendar size={16} strokeWidth={1.6} /></span>
              ) : (
                <LogoTile kind="connectors" name={s.connector} className="task-mark" />
              )}
              <span className="task-row-text">
                <span className="task-row-title">{s.title}</span>
                <span className="task-row-meta">{suggestionDetail(s, now)}</span>
              </span>
            </span>
            <span className="task-row-actions">
              <Button variant="ghost" size="xs" onPress={() => onHide(s.id)}>
                {t("tasks.suggestHide")}
              </Button>
              <Button size="xs" onPress={() => onStart(s.id)}>
                {t("tasks.suggestStart")}
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {failed && (
        <p className="task-problem" role="alert">
          {t("tasks.suggestFailed")}
        </p>
      )}
    </Group>
  )
}
