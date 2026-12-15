// The small pieces the New agent modal is built from (spec 042): the modal's frame (Body, Foot), a bordered block (Panel),
// one field's frame (FormField) and one "uses" row (UseRow). Looks live here once; the screens only compose them.
import { cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"

/** The modal's scrolling middle. `form` centres the 600px column under a hairline. */
export function Body({ form, className, ...props }: ComponentProps<"div"> & { form?: boolean }) {
  return <div {...props} className={cx("flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 pt-5 pb-6", form && "items-center border-t border-border", className)} />
}

/** The modal's fixed footer: actions in a row, `Foot.Spacer` pushes the rest to the end. */
export function Foot(props: ComponentProps<"footer">) {
  return <footer {...props} className={cx("flex items-center gap-2 border-t border-border px-5 py-3", props.className)} />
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
    <div {...props} className={cx("relative flex flex-col gap-1.5 transition-opacity duration-(--dur-fast) ease-out data-[pending]:opacity-50", FILL, half && "min-w-0 flex-1 basis-0 max-[720px]:w-full", className)}>
      {source && <span className={cx("absolute top-0 right-0 text-small leading-small", source.mine ? "font-medium text-fg-secondary" : "text-fg-dim")}>{source.text}</span>}
      {children}
    </div>
  )
}

/** A row of the "uses" list (a switch, or a connector with its state); alone it is its own panel. */
export function UseRow({ alone, className, ...props }: ComponentProps<"div"> & { alone?: boolean }) {
  return <div {...props} className={cx("flex min-h-12 items-center justify-between gap-3 px-4 py-2", FILL, alone ? "rounded-block border border-border bg-field" : "not-first:border-t not-first:border-border", className)} />
}

/** The quiet word at the end of a row or under a prompt. */
export function Dim({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("text-small text-fg-dim", className)} />
}

const PICK = {
  card: "min-h-32 flex-col gap-2.5 border-border p-3.5 focus-visible:border-accent-line",
  scratch: "items-center gap-4 border-border-strong p-4"
} as const

/** The look of a pick in the browse step (a template card, the "Do zero" row): opaque, hover and focus change only tone and border. */
export const pickStyles = (kind: keyof typeof PICK) =>
  cx("flex w-full cursor-pointer rounded-card border bg-canvas text-left text-fg transition-[background-color,border-color] duration-(--dur-fast) ease-out hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent", PICK[kind])

/** A group of the browse step: its title with a count, then its cards. */
export function Group({ title, count, label, children }: { title?: string; count: number; label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col gap-3">
      {title && <h3 className="m-0 flex items-baseline gap-2 text-body-sm font-semibold text-fg-secondary">{title}<span className="font-medium text-fg-dim tabular-nums">{count}</span></h3>}
      {children}
    </section>
  )
}
