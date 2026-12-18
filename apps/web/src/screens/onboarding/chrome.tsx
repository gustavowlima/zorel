// What the steps share: where you are (one honeycomb cell per step), the question, and the field that answers it.
import { t } from "@zorel/i18n"
import { cx } from "@zorel/ui"
import { STEPS } from "./rules"

/** The one field of a step. */
export const FIELD = "h-13 w-full rounded-item border border-border-strong bg-field px-4 text-center font-[inherit] text-title text-fg caret-accent outline-none transition-[border-color] duration-(--dur-fast) placeholder:text-fg-dim focus:border-border-field-focus"

const CELL = { done: "fill-accent stroke-accent", now: "fill-fg stroke-fg", todo: "fill-transparent stroke-border-strong" } as const

export function Progress({ at }: { at: number }) {
  return (
    <div className="flex items-center gap-1" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={at + 1} aria-label={t("firstRun.progress", { n: at + 1, total: STEPS.length })}>
      {STEPS.map((step, i) => (
        <svg key={step} viewBox="0 0 20 22" className="h-4 w-3.5" aria-hidden>
          <polygon points="10,2 18,6.5 18,15.5 10,20 2,15.5 2,6.5" strokeWidth={2} strokeLinejoin="round" className={cx("transition-[fill,stroke] duration-(--dur)", CELL[i === at ? "now" : i < at ? "done" : "todo"])} />
        </svg>
      ))}
    </div>
  )
}

/** The step's question and the line under it. */
export function Head({ title, lede }: { title: string; lede: string }) {
  return (
    <div className="text-center">
      <h1 className="m-0 text-headline leading-headline font-bold tracking-tight text-balance">{title}</h1>
      <p className="mt-2.5 mb-0 text-lead leading-lead text-pretty text-fg-muted">{lede}</p>
    </div>
  )
}
