// The queue above the box (GPUI `chat.rs` queue): how many replies are ahead, then each message waiting with Send now (while
// a reply runs), Edit (back to the box) and Remove.
import { t } from "@zorel/i18n"
import { Button, IconButton } from "@zorel/ui"
import { CornerDownRight, Pencil, Trash } from "@zorel/icons"

interface QueueTrayProps {
  texts: readonly string[]
  /** A reply runs: Send now shows. */
  busy: boolean
  /** A message didn't go and the queue waits: Send now shows, to try again. */
  parked: boolean
  repliesAhead: number
  /** Whether Send now of message `n` joins the running reply (else it stops it). */
  joins: (n: number) => boolean
  onSendNow: (n: number) => void
  onEdit: (n: number) => void
  onRemove: (n: number) => void
}

export function QueueTray({ texts, busy, parked, repliesAhead, joins, onSendNow, onEdit, onRemove }: QueueTrayProps) {
  if (texts.length === 0) return null
  return (
    <section className="flex flex-col rounded-card border border-border bg-surface px-3" aria-label={t("queue.label")}>
      {busy && repliesAhead > 0 && <div className="flex min-h-(--control-h-sm) items-center text-small text-fg-dim">{t("queue.ahead", { count: repliesAhead })}</div>}
      {texts.map((text, n) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: queued texts can repeat and have no id; the queue only appends and shifts.
        <div className="flex min-h-(--control-h) items-center gap-2 py-1 text-fg-secondary [&+&]:border-t [&+&]:border-border" key={n}>
          <CornerDownRight size={16} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{text}</span>
          {(busy || parked) && (
            <span title={busy ? (joins(n) ? t("queue.sendNowJoin") : t("queue.sendNowStop")) : undefined}>
              <Button variant="ghost" size="sm" onPress={() => onSendNow(n)}>
                <CornerDownRight size={16} aria-hidden />
                {t("queue.sendNow")}
              </Button>
            </span>
          )}
          <IconButton icon={Pencil} label={t("queue.edit")} onPress={() => onEdit(n)} />
          <IconButton icon={Trash} label={t("queue.remove")} onPress={() => onRemove(n)} />
        </div>
      ))}
    </section>
  )
}
