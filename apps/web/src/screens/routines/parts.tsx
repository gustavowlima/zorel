// The small pieces the routines screens share: a page, its header, a stack of fields, the small-caps heading, a problem line,
// a toggle chip, the outcome dot and the tinted tile. Each is one look written once; screens place them.
import { cx } from "@zorel/ui"
import type { ComponentProps, ElementType } from "react"

/** A routines page: fills the panel, scrolls inside. The editor and the run trace start from it too. */
export function RoutinePage({ className, ...props }: ComponentProps<"section">) {
  return <section {...props} className={cx("flex h-full min-h-0 flex-col gap-4 overflow-auto px-5.5 pt-5 pb-4", className)} />
}

/** The row at the top of a page: back link, title (taking the free space), then the page's actions. */
export function PageHeader({ className, ...props }: ComponentProps<"header">) {
  return <header {...props} className={cx("flex flex-wrap items-center gap-3", className)} />
}

PageHeader.Title = function Title({ className, ...props }: ComponentProps<"h1">) {
  return <h1 {...props} className={cx("m-0 me-auto text-title leading-title font-semibold", className)} />
}

/** "← Back" and other quiet links: `!` because the app's bare `a` rule is unlayered and would win over a utility colour. */
export const BACK_LINK = "inline-flex items-center gap-1.5 text-fg-muted! no-underline hover:text-fg!"

/** Fields and lines one under another. */
export function Stack({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex min-w-0 flex-col gap-2", className)} />
}

/** The small-caps label over a block (h2, h3 or h4 by where it sits). */
export function Heading({ as: Tag = "h2", className, ...props }: ComponentProps<"h2"> & { as?: ElementType }) {
  return <Tag {...props} className={cx("m-0 mb-2 flex items-center gap-2 text-label leading-label font-semibold tracking-[0.04em] text-fg-muted uppercase", className)} />
}

/** An error line under what caused it. */
export function Problem({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 text-danger", className)} />
}

/** A quiet line under a control. */
export function Hint({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 text-small text-fg-dim", className)} />
}

/** Pre-formatted output or an address. */
export const CODE = "m-0 max-h-60 overflow-auto rounded-block bg-code p-3 font-[family-name:ui-monospace,monospace] text-small leading-small break-words whitespace-pre-wrap"

/** A toggle chip (a day, a channel): pressed is `aria-pressed`. */
export function Chip({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={cx(
        "h-(--control-h-sm) rounded-control border border-border-strong bg-field px-3 text-fg-secondary [font:inherit] aria-pressed:border-accent-line aria-pressed:bg-accent-faint aria-pressed:text-fg",
        className
      )}
    />
  )
}

/** How a run ended, as a dot (the word travels with it, colour is never the only sign). */
const DOT: Record<string, string> = {
  needs: "border-warning bg-warning",
  something: "border-fg bg-fg"
}

export function Dot({ outcome }: { outcome: string | null | undefined }) {
  return <i aria-hidden className={cx("inline-block size-2 flex-none rounded-full border border-fg-dim", outcome && DOT[outcome])} />
}

/** An icon on a soft wash of `color` (any CSS colour, set at runtime). */
export function Tile({ color, size, className, style, ...props }: ComponentProps<"span"> & { color: string; size: number }) {
  return <span aria-hidden {...props} className={cx("inline-flex flex-none items-center justify-center rounded-block bg-(--tile)/16 text-(--tile)", className)} style={{ ...style, width: size, height: size, ["--tile" as string]: color }} />
}

/** A page with nothing to show but a message (load failed, not found, no agents). */
export function Empty({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-1 flex-col items-center justify-center gap-2 text-center", className)} />
}

/** The surface every routines card sits on (steps, delivery, runs, the week); `CARD` for a list that takes a class string. */
export const CARD = "rounded-card border border-border bg-surface"

export function Surface({ as: Tag = "div", className, ...props }: ComponentProps<"div"> & { as?: ElementType }) {
  return <Tag {...props} className={cx(CARD, className)} />
}

/** A name and the line under it, taking the space between a face and the controls. */
export function Lines({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("flex min-w-0 flex-1 flex-col", className)} />
}

Lines.Title = function Title({ muted, className, ...props }: ComponentProps<"span"> & { muted?: boolean }) {
  return <span {...props} className={cx("min-w-0 truncate font-medium", muted && "text-fg-muted", className)} />
}

Lines.Sub = function Sub({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} className={cx("min-w-0 truncate text-small text-fg-muted", className)} />
}
