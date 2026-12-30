import { Button, cx } from "@zorel/ui"
import type { ReactNode } from "react"

/** A block of Home: its title (with what it counts and where it leads), then the content. `side`: the right column's smaller title. */
export function Section({ title, count, aside, side, className, children }: { title: string; count?: number; aside?: ReactNode; side?: boolean; className?: string; children: ReactNode }) {
  return (
    <section className={cx("flex min-w-0 flex-col", side ? "gap-3" : "gap-4", className)} aria-label={title}>
      <div className="flex min-h-6 items-center gap-2">
        <h2 className={cx("m-0 font-semibold tracking-[-0.02em] text-fg", side ? "text-lead leading-lead" : "text-title leading-title")}>{title}</h2>
        {count !== undefined && <span className="text-small text-fg-muted tabular-nums">{count}</span>}
        {aside && <span className="ml-auto flex items-center gap-2 text-small text-fg-muted">{aside}</span>}
      </div>
      {children}
    </section>
  )
}

/** The quiet link at a title's end: muted ink, a wash under the pointer, a full target on touch. */
export function TitleLink({ onPress, children }: { onPress: () => void; children: ReactNode }) {
  return <Button variant="ghost" size="sm" className="-mr-3 text-small font-normal text-fg-muted touch:h-11" onPress={onPress}>{children}</Button>
}

/** A row of the right column: no box, a wash under the pointer that reaches past the text. */
export const SIDE_ROW = "-mx-2 flex min-h-14 w-[calc(100%+var(--spacing)*4)] cursor-default items-center gap-3 rounded-control border-0 bg-transparent px-2 py-2 text-left text-inherit [font:inherit] transition-colors duration-(--dur-fast) enabled:hover:bg-hover enabled:active:bg-select motion-reduce:transition-none"
