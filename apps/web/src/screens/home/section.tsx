import { Button, cx, groupTitleStyles } from "@zorel/ui"
import type { ReactNode } from "react"

/** A block of Home: its title (with what it counts and where it leads), then the content. */
export function Section({ title, count, aside, className, children }: { title: string; count?: number; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cx("flex min-w-0 flex-col", "gap-3", className)} aria-label={title}>
      <div className="flex min-h-6 items-center gap-2">
        <h2 className={groupTitleStyles}>{title}</h2>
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

/** A card of rows with a hairline between them; on a phone the rows sit on the page. */
export const CARD = "flex flex-col overflow-hidden rounded-card border border-border bg-surface *:relative *:not-first:after:absolute *:not-first:after:inset-x-5 *:not-first:after:top-0 *:not-first:after:h-px *:not-first:after:bg-border phone:overflow-visible phone:border-0 phone:bg-transparent phone:*:after:hidden"

/** A row of the right column: when or who, the name with a quiet line under it, how it stands at the end. */
export const SIDE_ROW = "flex min-h-14 w-full cursor-default items-center gap-3 border-0 bg-transparent px-5 py-2 text-left text-inherit transition-colors duration-(--dur-fast) hover:bg-hover active:bg-select motion-reduce:transition-none phone:px-0"
