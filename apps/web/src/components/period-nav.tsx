// What a calendar has in every place that shows one (Agenda, Routines): its period in the screen's bar, and the strip at the window's foot.
import { ChevronLeft, ChevronRight } from "@zorel/icons"
import { Button, IconButton } from "@zorel/ui"
import type { ReactNode } from "react"

/** The strip at the foot of a calendar: what the colours mean, then what the calendar shows. */
export const FOOT = "flex min-h-9 flex-none flex-wrap items-center gap-x-5 gap-y-1 text-small text-fg-muted not-phone:border-t not-phone:border-border not-phone:px-(--page-pad) not-phone:py-1"

/** Beside the bar's title: the arrows, the period, the way back to today. A phone puts it at the end of the bar's second line. */
export function PeriodNav({ range, labels, today, onMove, children }: { range?: string | undefined; labels: readonly [string, string]; /** The words of the way back; none, no button. */ today?: string | undefined; /** -1, 1, or 0 for today. */ onMove: (delta: number) => void; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-1 not-phone:order-first not-phone:mr-auto phone:order-6! phone:ml-auto">
      <IconButton icon={ChevronLeft} label={labels[0]} onPress={() => onMove(-1)} />
      <IconButton icon={ChevronRight} label={labels[1]} onPress={() => onMove(1)} />
      {range && <strong className="px-1.5 text-body-sm font-medium text-fg-secondary tabular-nums">{range}</strong>}
      {today && <Button variant="ghost" onPress={() => onMove(0)}>{today}</Button>}
      {children}
    </div>
  )
}
