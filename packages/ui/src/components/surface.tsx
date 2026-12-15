import type { ComponentProps, HTMLAttributes, ReactNode } from "react"
import { cva } from "class-variance-authority"
import { cx } from "../cx.ts"

/** A bordered block. `glass` is the translucent, blurred one for a panel that floats over a moving backdrop (the sign-in card). */
export function Card({ glass, className, ...props }: HTMLAttributes<HTMLDivElement> & { glass?: boolean }) {
  return <div {...props} className={cx("zr-card rounded-card border border-border p-4 transition-colors duration-(--dur-fast)", glass ? "bg-canvas/60 backdrop-blur-xl" : "bg-surface", className)} />
}

/** A screen's content: fills the panel edge to edge with --page-pad at the sides, never a centred column (a column is for
 * reading, in chat and Home). Every page starts here so toolbars and content line up on all of them; a page's own class
 * only sets how its blocks are spaced. */
export function Page({ className, ...props }: ComponentProps<"section">) {
  return <section {...props} className={cx("zr-page flex w-full flex-col gap-4 px-(--page-pad) pt-6 pb-8", className)} />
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
