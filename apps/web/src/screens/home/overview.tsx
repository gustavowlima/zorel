// "At a glance": four live counts of what is going on; each card opens the place where that lives.
import { formatTime, t } from "@zorel/i18n"
import { cx } from "@zorel/ui"
import type { ReactNode } from "react"
import { useNavigate } from "react-router"
import { chatTitle } from "../../shell/labels"
import { paths } from "../../shell/navigation"
import type { Approval, Chat, Routine, Statuses } from "../../shell/types"

interface Stat {
  id: string
  label: string
  value: ReactNode
  detail: string
  to: string
  tone?: "warning" | "accent"
}

const TONE = { warning: "text-warning", accent: "text-accent-text" } as const

export function Overview({ needs, working, tasks, next, statuses }: { needs: readonly Approval[]; working: readonly Chat[]; tasks: number; next: Routine | undefined; statuses: Statuses }) {
  const navigate = useNavigate()
  const busy = working[0]
  const stats: Stat[] = [
    { id: "needs", label: t("home.sum.pending"), value: needs.length, detail: needs.length > 0 ? t("home.overview.needsOpen") : t("home.overview.needsNone"), to: paths.inbox, tone: needs.length > 0 ? "warning" : undefined },
    { id: "working", label: t("home.sum.working"), value: working.length, detail: busy ? `${chatTitle(busy)}${statuses.get(busy.id)?.label ? ` · ${statuses.get(busy.id)?.label}` : ""}` : t("home.overview.workingNone"), to: busy ? paths.chat(busy.id) : paths.agents, tone: working.length > 0 ? "accent" : undefined },
    { id: "tasks", label: t("home.overview.tasks"), value: tasks, detail: tasks > 0 ? t("home.overview.tasksOpen") : t("home.overview.tasksNone"), to: "/tasks" },
    { id: "next", label: t("home.overview.next"), value: next?.nextRunAt ? formatTime(next.nextRunAt) : "–", detail: next ? next.name : t("home.overview.nextNone"), to: "/routines" }
  ]
  return (
    <section className="grid grid-cols-4 gap-2.5 max-[900px]:grid-cols-2" aria-label={t("home.overview.title")}>
      {stats.map((s) => (
        <button key={s.id} type="button" className="flex min-w-0 cursor-default flex-col gap-0.5 rounded-card border border-border bg-surface px-3.5 py-3 text-left font-[inherit] transition-colors duration-(--dur-fast) hover:bg-hover motion-reduce:transition-none" onClick={() => navigate(s.to)}>
          <span className="text-small text-fg-muted">{s.label}</span>
          <span className={cx("text-title leading-title font-semibold tabular-nums", s.tone ? TONE[s.tone] : "text-fg")}>{s.value}</span>
          <span className="truncate text-small-sm text-fg-muted">{s.detail}</span>
        </button>
      ))}
    </section>
  )
}
