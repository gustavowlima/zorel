// The small pieces every Projects tab repeats: a titled block of the main column or of the side one, the faces of who takes part, the muted and error texts, a failed load. The cards and rows are @zorel/ui's (SettingsCard, SettingRow, SettingLink).
import { AgentFace, cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"
import type { Agent } from "./types"

/** A quiet button at the end of a title's line: its words, not its padding, stand on the column's edge. */
export const BAR_END = "-mr-2.5"

/** The page's body: its blocks, a generous gap apart. */
export function Body({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-12 phone:gap-8">{children}</div>
}

/** One titled block (title, what stands at the end of its line, then the content). `side`: the quieter title of the side column. */
export function Block({ title, bar, side, children }: { title: ReactNode; bar?: ReactNode; side?: boolean; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 phone:gap-3">
      <div className="flex min-h-(--leading-lead) flex-wrap items-center gap-x-3 gap-y-1">
        <Heading className={cx("min-w-0 flex-1", side && "text-lead leading-lead tracking-[-0.01em]")}>{title}</Heading>
        {bar}
      </div>
      {children}
    </section>
  )
}

export function Heading({ className, ...props }: ComponentProps<"h2">) {
  return <h2 {...props} className={cx("m-0 text-title leading-title font-semibold tracking-[-0.02em] text-fg", className)} />
}

/** The faces of who takes part, side by side; past `max`, how many more. */
export function Faces({ ids, agents, max = 3, className }: { ids: readonly string[]; agents: readonly Agent[]; max?: number; className?: string }) {
  const known = ids.flatMap((id) => agents.find((a) => a.id === id) ?? [])
  return (
    <span className={cx("inline-flex flex-none items-center gap-1", className)} aria-hidden>
      {known.slice(0, max).map((a) => <AgentFace key={a.id} name={a.name} color={a.color} position={agents.indexOf(a)} size={24} />)}
      {known.length > max && <span className="text-small text-fg-muted">+{known.length - max}</span>}
    </span>
  )
}

export function Muted({ className, ...props }: ComponentProps<"p">) {
  return <p {...props} className={cx("m-0 text-fg-muted", className)} />
}

export function ErrorText(props: ComponentProps<"p">) {
  return <p role="alert" {...props} className="m-0 text-danger" />
}

/** A failed load: the message and its retry, on a card. */
export function Failed({ children }: { children: ReactNode }) {
  return <div role="alert" className="flex items-center gap-4 rounded-card border border-border bg-surface p-5 text-fg-muted">{children}</div>
}
