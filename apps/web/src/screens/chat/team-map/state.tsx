// How a part of the team stands, to be seen at a glance, and the clock of one at work.
import { Ban, Check, Clock, Close, type ZIcon } from "@zorel/icons"
import { formatDuration } from "@zorel/i18n"
import { cx, Pill, spinnerStyles } from "@zorel/ui"
import { useEffect, useState } from "react"
import { clock, type PartLook } from "../model/team"
import { m } from "./messages"

const SECOND = 1000
/** How long it has been, a step a second while it `runs`: `ms` is what it was at `readAt`. */
function useRunning(ms: number, readAt: number, runs: boolean): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!runs) return
    const id = setInterval(() => setNow(Date.now()), SECOND)
    return () => clearInterval(id)
  }, [runs])
  return runs ? ms + Math.max(0, now - readAt) : ms
}

interface Running {
  ms: number
  readAt: number
  runs: boolean
}
const Clockwork = ({ ms, readAt }: Omit<Running, "runs">) => <span className="tabular-nums">{clock(useRunning(ms, readAt, true))}</span>
/** The same in words ("2 min 24 s"). */
export const Spent = ({ ms, readAt, runs }: Running) => <span className="tabular-nums">{formatDuration(useRunning(ms, readAt, runs))}</span>

const LOOK: Record<Exclude<PartLook, "running">, readonly [ZIcon | undefined, "neutral" | "success" | "warning" | "danger"]> = {
  queued: [undefined, "neutral"], done: [Check, "success"], needs: [Clock, "warning"], partial: [undefined, "warning"], failed: [Close, "danger"], stopped: [Ban, "neutral"]
}

/** On a card a part at work shows its clock; `full` says every state in words. */
export function StatePill({ look, ms, readAt, full = false }: { look: PartLook; ms: number; readAt: number; full?: boolean }) {
  const word = m(full && look === "needs" ? "full_needs" : look)
  if (look === "running")
    return (
      <Pill tone="success" className="flex-none gap-1.5">
        <span className={cx(spinnerStyles, "size-3 border-t-success!")} aria-hidden />
        {full ? word : <Clockwork ms={ms} readAt={readAt} />}
      </Pill>
    )
  const [Icon, tone] = LOOK[look]
  return <Pill tone={tone} className="flex-none gap-1.5">{Icon && <Icon size={12} aria-hidden />}{word}</Pill>
}
