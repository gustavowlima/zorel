// The small pieces the New agent modal is built from (spec 042): the modal's frame (Body, Foot), a bordered block (Panel),
// one field's frame (FormField) and one "uses" row (UseRow). Looks live here once; the screens only compose them.
import { cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"

/** The dialog around the form: its own padding goes, for a fixed head and foot. */
export const MODAL = "na-modal [&_.zr-dialog]:h-[min(var(--na-height,44rem),calc(var(--dialog-room)-0.5rem+2px))] [&_.zr-dialog]:gap-0! [&_.zr-dialog]:p-0!"

/** The modal's scrolling middle. `form` places the editor under a hairline. */
export function Body({ form, className, ...props }: ComponentProps<"div"> & { form?: boolean }) {
  return <div {...props} className={cx("flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain px-6 pt-5 pb-6 max-[600px]:px-4 max-[600px]:py-4", form && "items-center border-t border-border", className)} />
}

/** The modal's fixed footer: actions in a row, `Foot.Spacer` pushes the rest to the end. */
export function Foot(props: ComponentProps<"footer">) {
  return <footer {...props} className={cx("flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-6 py-3 max-[600px]:px-4", props.className)} />
}
Foot.Spacer = function Spacer() {
  return <span className="flex-1" />
}

/** A bordered block on the field tone (a fold, the uses list, the prompt); `strong` is the prompt's firmer border. */
export function Panel({ strong, className, ...props }: ComponentProps<"div"> & { strong?: boolean }) {
  return <div {...props} className={cx("rounded-block border bg-field", strong ? "border-border-strong" : "border-border", className)} />
}

const FILL = "data-[filled]:animate-[na-fill_var(--dur)_var(--ease-out)_both] motion-reduce:data-[filled]:animate-none"

/** One field's frame: the source label at the top right of its label, the quiet (pending) and ease-in (filled) states. */
export function FormField({ source, half, className, children, ...props }: ComponentProps<"div"> & { source?: { text: string; mine: boolean }; half?: boolean; children: ReactNode }) {
  return (
    <div {...props} className={cx("relative flex min-w-0 flex-col gap-1.5 transition-opacity duration-(--dur-fast) ease-out data-[pending]:opacity-50", FILL, half && "w-full", className)}>
      {source && <span className={cx("pointer-events-none absolute top-0 right-0 text-small-sm leading-small", source.mine ? "font-medium text-fg-secondary" : "text-fg-dim")}>{source.text}</span>}
      {children}
    </div>
  )
}

/** A row of the "uses" list (a switch, or a connector with its state); alone it is its own panel. */
export function UseRow({ alone, className, ...props }: ComponentProps<"div"> & { alone?: boolean }) {
  return <div {...props} className={cx("flex min-h-11 items-center justify-between gap-3 px-4 py-2", FILL, alone ? "rounded-block border border-border bg-field" : "not-first:border-t not-first:border-border", className)} />
}

/** The quiet word at the end of a row or under a prompt. */
export function Dim({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("text-small text-fg-dim", className)} />
}

const PICK = {
  card: "min-w-0 flex-col gap-2.5 border-border p-3.5 focus-visible:border-border-focus"
} as const

/** The look of a pick in the browse step (a template card, the "Do zero" row): opaque, hover and focus change only tone and border. */
export const pickStyles = (kind: keyof typeof PICK) =>
  cx("flex w-full cursor-default rounded-card border bg-surface text-left text-fg transition-[background-color,border-color] duration-(--dur-fast) ease-out hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus", PICK[kind])

/** A group of the browse step: its title with a count, then its cards. */
export function Group({ title, count, label, children }: { title?: string; count: number; label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-3">
      {title && <h3 className="m-0 flex items-baseline gap-2 text-lead leading-lead font-semibold text-fg">{title}<span aria-hidden className="text-small font-medium text-fg-muted tabular-nums">{count}</span></h3>}
      {children}
    </section>
  )
}
