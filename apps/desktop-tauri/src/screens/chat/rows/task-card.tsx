// A teammate's report on a task as a card (task.rs): how it went, what came of it, how it was checked, and "Open the task".
import { t, type MessageKey } from "@zorel/i18n"
import { PanelRight } from "lucide-react"
import { Button } from "@zorel/ui"
import { useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import type { Report } from "../model/rules"

const TONE = { done: "success", partial: "warning", blocked: "danger" } as const

export function TaskCard({ report }: { report: Report }) {
  const ctx = useChatCtx()
  return (
    <section className="chat-task-card" aria-label={t("task.open")}>
      <div className={`chat-task-status chat-tone-${TONE[report.status]}`}>
        <span className="chat-dot" aria-hidden />
        {t(`task.status.${report.status}` as MessageKey)}
      </div>
      <Markdown text={report.result} />
      {report.evidence ? (
        <div>
          <p className="chat-tone-dim chat-small">{t("task.evidence")}</p>
          <p className="chat-tone-secondary">{report.evidence}</p>
        </div>
      ) : null}
      <div>
        <Button size="sm" onPress={() => ctx.actions.openTask(report.task)}>
          <PanelRight size={14} strokeWidth={1.6} aria-hidden />
          {t("task.open")}
        </Button>
      </div>
    </section>
  )
}
