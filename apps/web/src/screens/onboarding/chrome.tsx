// What the steps share: where you are (one bar per step), the question, and the field that answers it.
import { t } from "@zorel/i18n"
import { cx } from "@zorel/ui"
import { STEPS } from "./rules"

/** The one field of a step. */
export const FIELD = "h-12 w-full rounded-control border border-border-field bg-field px-3.5 font-[inherit] text-title text-fg outline-none transition-[border-color] duration-(--dur-fast) placeholder:text-fg-dim focus:border-border-field-focus"

export function Progress({ at }: { at: number }) {
  return (
    <div className="mx-auto flex w-28 gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={at + 1} aria-label={t("firstRun.progress", { n: at + 1, total: STEPS.length })}>
      {STEPS.map((step, i) => (
        <span key={step} className="h-1 flex-1 overflow-hidden rounded-full bg-control-active"><span className={cx("block h-full origin-left bg-primary transition-transform duration-500 ease-out motion-reduce:transition-none", i > at && "scale-x-0")} /></span>
      ))}
    </div>
  )
}

/** The step's question and the line under it. It can take the focus, for a step with nothing to type. */
export function Head({ title, lede }: { title: string; lede: string }) {
  return (
    <div>
      <h1 tabIndex={-1} className="m-0 text-headline leading-headline font-semibold tracking-tight text-balance outline-none min-[960px]:text-display min-[960px]:leading-display">{title}</h1>
      <p className="mt-3 mb-0 text-body leading-body text-pretty text-fg-muted">{lede}</p>
    </div>
  )
}
