// The small pieces every Projects tab repeats: the faces of who takes part, the muted and error texts, a failed load. The cards and rows are @zorel/ui's (SettingsCard, SettingRow, SettingLink).
import { AgentFace, cx } from "@zorel/ui"
import type { ComponentProps, ReactNode } from "react"
import type { Agent } from "./types"

/** A quiet button at the end of a title's line: its words, not its padding, stand on the column's edge. */
export const BAR_END = "-mr-2.5"

/** A SettingsCard inside a ListGroup, which is the card (on a phone the group has none, so this one stays). */
export const FLUSH = "not-phone:rounded-none not-phone:border-0 not-phone:bg-transparent"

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
