// The small pieces every Projects tab repeats: a titled block, the muted and error texts, a failed load. The rows are @zorel/ui's (SettingsCard, SettingRow, SettingLink).
import { cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"

/** The page's body: its blocks, a generous gap apart. */
export function Body({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-8">{children}</div>
}

/** One titled block of a tab (title, optional hint, then the content). */
export function Block({ title, bar, children }: { title: ReactNode; bar?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      {bar ? <div className="flex items-center gap-2"><Heading className="min-w-0 flex-1">{title}</Heading>{bar}</div> : <Heading>{title}</Heading>}
      {children}
    </section>
  )
}

export function Heading({ className, ...props }: ComponentProps<"h2">) {
  return <h2 {...props} className={cx("m-0 text-lead leading-lead font-semibold text-fg", className)} />
}

export function Muted({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 text-fg-muted", className)} />
}

export function ErrorText(props: ComponentProps<"p">) {
  return <p role="alert" {...props} className="m-0 text-danger" />
}

/** A failed load: the message and its retry, on a card. */
export function Failed({ children }: { children: ReactNode }) {
  return <div role="alert" className="flex items-center gap-4 rounded-card border border-border bg-surface p-4 text-fg-muted">{children}</div>
}
