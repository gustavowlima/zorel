import { useEffect, useState } from "react"
import { locale, t } from "@zorel/i18n"
import { Check } from "@zorel/icons"

const SKETCH = {
  text: "M2 4H98M2 14H88M2 24H60",
  bars: "M8 34V22M29 34V14M50 34V26M71 34V9M92 34V3",
  line: "M3 30L24 18L45 23L70 8L97 4",
  list: "M3 4H9M20 4H92M3 16H9M20 16H76M3 28H9M20 28H84"
}

// Examples, the same in every Zorel. Never the account's own tasks: before signing in, the page shows nothing of it.
const LANES = [
  [["meeting", "text"], ["report", "bars", "ink"], ["inbox", "list"], ["contract", "text", "sky"]],
  [["week", "list", "sky"], ["proposal", "text"], ["budget", "line"], ["post", "text", "ink"]],
  [["research", "line", "ink"], ["invoices", "list"], ["slides", "bars", "sky"], ["followup", "list"]]
] as const

function Layer({ done }: { done?: boolean }) {
  return (
    <div className="zr-day-layer" data-done={done || undefined}>
      {LANES.map((lane) => (
        <div key={lane[0][0]} className="zr-day-lane">
          {/* Twice, so the loop has no seam. */}
          {[0, 1].map((copy) => (
            <div key={copy}>
              {lane.map(([task, sketch, tone]) => (
                <div key={task} className="zr-day-task" data-tone={tone}>
                  <div>{t(`auth.day.${task}`)}{done && <Check size={18} className="shrink-0" />}</div>
                  <svg aria-hidden viewBox="0 0 100 36" fill="none" stroke="currentColor" strokeWidth={sketch === "bars" ? 11 : 2.4} strokeLinecap={sketch === "bars" ? "butt" : "round"} strokeLinejoin="round"><path d={SKETCH[sketch]} /></svg>
                </div>
              ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

const clock = () => new Date().toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })

/** The poster of the sign-in pages, over the form on a phone and beside it at a computer: a day of work rising through the present. Below
 * the line a task is an outline, above it is done; signing in (`done`) finishes the day. The motion is in auth-theme.css. */
export function Day({ done }: { done: boolean }) {
  const [now, setNow] = useState(clock)
  useEffect(() => {
    const timer = setInterval(() => setNow(clock()), 5000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="zr-day" data-done={done || undefined} aria-hidden>
      <Layer />
      <Layer done />
      <div className="zr-day-now"><span>{now}</span></div>
    </div>
  )
}
