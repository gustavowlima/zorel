import type { ReactNode } from "react"

export const MUTED_NUM = "text-small text-fg-muted tabular-nums"

export function Section({ title, count, aside, children }: { title: string; count?: number; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <div className="flex h-(--control-h-sm) items-center gap-2 phone:h-auto phone:min-h-(--control-h-sm) phone:flex-wrap phone:gap-y-0">
        <h2 className="m-0 text-lead leading-lead font-semibold text-fg">{title}</h2>
        {count !== undefined && <span className={MUTED_NUM}>{count}</span>}
        <span className="flex-1" />
        {aside && <span className="flex items-center has-[button]:-mr-2.5">{aside}</span>}
      </div>
      {children}
    </section>
  )
}
