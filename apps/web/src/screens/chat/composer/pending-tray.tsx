// The pending tray (GPUI `chat/tray.rs`): the decisions an agent of this chat waits on, one card at a time, right above the
// box. Questions keep their own card; the tray is for yes-or-no asks. The caller maps its approvals to `Decision`.
import { t } from "@zorel/i18n"
import { Button, IconButton } from "@zorel/ui"
import { ChevronLeft, ChevronRight, ShieldAlert } from "@zorel/icons"
import { useState } from "react"

export interface Decision {
  id: string
  agentName: string
  /** What it does ("Run a command on this computer"). */
  title: string
  /** The approval can be allowed for good. */
  canAlways: boolean
}
export type Outcome = "approved" | "always" | "denied"

/** The tray's position after a step by `by` over `n` decisions: it stops at the ends (the arrows disable there). */
export const step = (at: number, by: number, n: number): number => Math.min(Math.max(0, at + by), Math.max(0, n - 1))

export function PendingTray({ decisions, onDecide, onSeeWhere }: { decisions: readonly Decision[]; onDecide: (id: string, outcome: Outcome) => void; onSeeWhere?: (id: string) => void }) {
  const [at, setAt] = useState(0)
  const n = decisions.length
  if (n === 0) return null
  const here = Math.min(at, n - 1)
  const d = decisions[here]!
  return (
    <section className="flex flex-col gap-2.5 rounded-card border border-border-strong bg-surface px-4.5 py-4" aria-label={t("nav.needsYou")}>
      <div className="flex min-h-6.5 items-center gap-2">
        <ShieldAlert size={16} aria-hidden className="text-warning" />
        <span className="min-w-0 flex-1 truncate text-body-xs font-medium text-warning">{t("chat.tray.asks", { agent: d.agentName })}</span>
        {n > 1 && (
          <>
            <span className="text-body-xs text-fg-muted tabular-nums">{t("chat.tray.count", { at: here + 1, total: n })}</span>
            <IconButton icon={ChevronLeft} label={t("chat.tray.prev")} isDisabled={step(here, -1, n) === here} onPress={() => setAt(step(here, -1, n))} />
            <IconButton icon={ChevronRight} label={t("chat.tray.next")} isDisabled={step(here, 1, n) === here} onPress={() => setAt(step(here, 1, n))} />
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-60 flex-1 text-lead leading-body font-semibold wrap-anywhere text-fg">{d.title}</span>
        {onSeeWhere && <Button variant="ghost" size="sm" onPress={() => onSeeWhere(d.id)}>{t("chat.tray.seeWhere")}</Button>}
        {d.canAlways && <span title={t("approval.allowAlwaysHint")}><Button variant="ghost" size="sm" onPress={() => onDecide(d.id, "always")}>{t("approval.allowAlways")}</Button></span>}
        <Button size="sm" onPress={() => onDecide(d.id, "denied")}>{t("approval.deny")}</Button>
        <Button variant="primary" size="sm" onPress={() => onDecide(d.id, "approved")}>{t("chat.tray.approve")}</Button>
      </div>
    </section>
  )
}
