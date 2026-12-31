import type { ComponentProps, ReactNode } from "react"
import { cx } from "../cx"

/** The shell of every panel beside a screen (on a phone, over the whole of it): the left hairline and one motion. It slides in; inside <Presence> it slides out too (`.zr-drawer`). */
export function SidePanel({ className, ...props }: ComponentProps<"aside">) {
  return <aside {...props} className={cx("zr-drawer relative flex h-full min-h-0 flex-none animate-drawer-in flex-col border-l border-border bg-surface motion-reduce:animate-none phone:fixed phone:inset-0 phone:z-40 phone:h-auto phone:w-full! phone:max-w-none phone:min-w-0 phone:border-l-0 phone:pad-safe", className)} />
}

/** A group inside a side panel: a quiet title, its count, a small action at the end of the line, then the rows. A hairline parts one group from the next. */
export function SideGroup({ title, count, action, className, children }: { title: ReactNode; count?: number | undefined; action?: ReactNode; className?: string; children?: ReactNode }) {
  return (
    <section aria-label={typeof title === "string" ? title : undefined} className={cx("flex flex-none flex-col gap-1 border-b border-border px-4 pt-2.5 pb-3.5 last:border-b-0", className)}>
      <header className="flex min-h-(--control-h-sm) items-center gap-1.5 text-small leading-small">
        <h2 className="m-0 min-w-0 truncate font-medium text-fg-muted">{title}</h2>
        {count !== undefined && <span className="text-fg-dim tabular-nums">{count}</span>}
        {action && <span className="-mr-1.5 ml-auto flex flex-none items-center gap-1">{action}</span>}
      </header>
      {children}
    </section>
  )
}

const SIDE_ROW = "-mx-2 flex min-h-9 w-[calc(100%+var(--spacing)*4)] cursor-default items-center gap-2.5 rounded-control-sm border-0 bg-transparent px-2 text-left text-body-sm leading-(--leading-small) text-fg no-underline touch:min-h-11"
/** A row of a side panel: a 24px face or icon, its name, what it is at the end. `press` for one that opens something. */
export const sideRowStyles = { still: SIDE_ROW, press: `${SIDE_ROW} transition-colors duration-(--dur-fast) hover:bg-hover active:bg-select motion-reduce:transition-none` } as const
