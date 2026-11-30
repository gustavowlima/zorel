// The queue above the box (GPUI `chat.rs` queue): how many replies are ahead, then each message waiting with Send now (while
// a reply runs), Edit (back to the box) and Remove.
import { t } from "@zorel/i18n"
import { Button, IconButton } from "@zorel/ui"
import { CornerDownRight, Pencil, Trash2 } from "lucide-react"

interface QueueTrayProps {
  texts: readonly string[]
  /** A reply runs: Send now shows. */
  busy: boolean
  repliesAhead: number
  /** Whether Send now of message `n` joins the running reply (else it stops it). */
  joins: (n: number) => boolean
  onSendNow: (n: number) => void
  onEdit: (n: number) => void
  onRemove: (n: number) => void
}

export function QueueTray({ texts, busy, repliesAhead, joins, onSendNow, onEdit, onRemove }: QueueTrayProps) {
  if (texts.length === 0) return null
  return (
    <section className="zr-queue" aria-label={t("queue.label")}>
      {busy && repliesAhead > 0 && <div className="zr-queue-ahead">{t("queue.ahead", { count: repliesAhead })}</div>}
      {texts.map((text, n) => (
        <div className="zr-queue-row" key={n}>
          <CornerDownRight size={16} aria-hidden />
          <span className="zr-queue-text">{text}</span>
          {busy && (
            <span title={joins(n) ? t("queue.sendNowJoin") : t("queue.sendNowStop")}>
              <Button variant="ghost" size="sm" onPress={() => onSendNow(n)}>
                <CornerDownRight size={14} aria-hidden />
                {t("queue.sendNow")}
              </Button>
            </span>
          )}
          <IconButton icon={Pencil} label={t("queue.edit")} onPress={() => onEdit(n)} />
          <IconButton icon={Trash2} label={t("queue.remove")} onPress={() => onRemove(n)} />
        </div>
      ))}
    </section>
  )
}
