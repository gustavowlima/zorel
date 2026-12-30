import type { ComponentProps, HTMLAttributes, ReactNode } from "react"
import { cva } from "class-variance-authority"
import { cx } from "../cx"

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div {...props} className={cx("zr-card rounded-card border border-border bg-surface p-4 transition-colors duration-(--dur-fast)", className)} />
}

/** A screen's content: one centred column (--page-max), the same the top bar's title stands on. `wide` fills the sheet: a board, a
 * calendar, a map (its TopBar takes `wide` too). Every page starts here so titles and content line up on all of them. */
export function Page({ className, wide, ...props }: ComponentProps<"section"> & { wide?: boolean }) {
  return <section {...props} className={cx("zr-page flex w-full flex-col gap-12 px-(--page-pad) pt-2 pb-16 phone:gap-8 phone:pb-8", !wide && "mx-auto max-w-(--page-max)", className)} />
}

const pillStyles = cva("zr-pill inline-flex h-5.5 items-center rounded-full px-2.5 text-label font-medium", {
  variants: {
    tone: {
      neutral: "bg-control text-fg-secondary",
      accent: "zr-pill-accent bg-accent-soft text-accent-text",
      success: "zr-pill-success bg-success-soft text-success",
      warning: "bg-wait-soft text-warning",
      danger: "bg-danger-soft text-danger"
    }
  },
  defaultVariants: { tone: "neutral" }
})

export function Pill({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "accent" | "success" | "warning" | "danger"; className?: string }) {
  return <span className={cx(pillStyles({ tone }), className)}>{children}</span>
}

/** A ring that turns. Reduced motion slows it; Settings > Appearance "motion off" keeps it turning (components.css). */
export const spinnerStyles = "zr-spinner inline-block size-4 animate-spin-ring rounded-full border-2 border-border-strong border-t-accent motion-reduce:[animation-duration:3s]"

export function Spinner({ label, className }: { label: string; className?: string }) {
  return <span role="status" aria-label={label} className={cx(spinnerStyles, className)} />
}

/** Artifact content that is still loading: one centred ring, no content skeleton. Fills its container (min-height keeps the
 * layout from jumping when the content lands) and only shows after a short delay so a fast load never flashes. */
export function CenterSpinner({ label, size = 28, className }: { label: string; size?: number; className?: string }) {
  return (
    <div className={cx("zr-center-spinner flex size-full min-h-40 flex-1 animate-appear items-center justify-center opacity-0", className)} role="status" aria-label={label}>
      <span aria-hidden className={cx(spinnerStyles, "motion-reduce:animate-none motion-off:animate-none")} style={{ width: size, height: size }} />
    </div>
  )
}
