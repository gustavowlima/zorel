// What the steps share: where you are (one dot per step), the question, and the field that answers it.
import { t } from "@zorel/i18n"
import { cx } from "@zorel/ui"
import { STEPS } from "./rules"

/** The one field of a step. */
export const FIELD = "h-13 w-full rounded-control border border-border-strong bg-field px-4 text-center font-[inherit] text-title text-fg caret-accent outline-none transition-[border-color] duration-(--dur-fast) placeholder:text-fg-dim focus:border-border-field-focus"

const DOT = { done: "w-2 bg-fg-muted", now: "w-5 bg-fg", todo: "w-2 bg-control-active" } as const

export function Progress({ at }: { at: number }) {
  return (
    <div className="flex items-center gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={at + 1} aria-label={t("firstRun.progress", { n: at + 1, total: STEPS.length })}>
      {STEPS.map((step, i) => (
        <span key={step} className={cx("h-2 rounded-full transition-[width,background-color] duration-(--dur)", DOT[i === at ? "now" : i < at ? "done" : "todo"])} />
      ))}
    </div>
  )
}

/** The step's question and the line under it. */
export function Head({ title, lede }: { title: string; lede: string }) {
  return (
    <div className="text-center">
      <h1 className="m-0 text-headline leading-headline font-semibold tracking-tight text-balance">{title}</h1>
      <p className="mt-2.5 mb-0 text-body text-pretty text-fg-muted">{lede}</p>
    </div>
  )
}
