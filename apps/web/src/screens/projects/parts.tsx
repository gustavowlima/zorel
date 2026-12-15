// The small pieces every Projects tab repeats: a titled block, its card of rows, a row, a name over a quiet line, the muted and error texts.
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
  return <h2 {...props} className={cx("m-0 text-small leading-small font-medium text-fg-muted", className)} />
}

export function Muted({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 text-fg-muted", className)} />
}

export function ErrorText(props: ComponentProps<"p">) {
  return <p role="alert" {...props} className="m-0 text-danger" />
}

/** An opaque card holding rows. */
export function Rows({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("flex flex-col rounded-block border border-border bg-surface p-2", className)} />
}

/** A failed load: the message and its retry, on a card. */
export function Failed({ children }: { children: ReactNode }) {
  return <div role="alert" className="flex items-center gap-4 rounded-card border border-border bg-surface p-4 text-fg-muted">{children}</div>
}

const ROW = "flex w-full items-center gap-3 rounded-item border-0 bg-transparent px-3 py-2.5 text-left font-[inherit] text-inherit"

/** A row inside Rows; a button when it opens something (hover shows it), a plain div otherwise. */
export function Row({ as = "div", className, ...props }: { as?: "div" | "button"; type?: "button" } & ComponentProps<"div">) {
  const Tag = as as "div"
  return <Tag {...props} className={cx(ROW, as === "button" && "cursor-default transition-colors duration-(--dur-fast) hover:bg-hover", className)} />
}

/** A name with a quiet line under it (a role, a path, a hint). */
export function NameSub({ name, sub, mono }: { name: ReactNode; sub: ReactNode; mono?: boolean }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="font-medium">{name}</span><br />
      <span className={cx("text-fg-muted", mono && "text-small break-words font-[ui-monospace,SF_Mono,Menlo,monospace]")}>{sub}</span>
    </span>
  )
}
