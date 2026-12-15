// A teammate's report on a task as a card (task.rs): how it went, what came of it, how it was checked, and "Open the task".
import { t, type MessageKey } from "@zorel/i18n"
import { PanelRight } from "@zorel/icons"
import { Button, cx } from "@zorel/ui"
import { TONE } from "../ui"
import { Dot, RowCard } from "./parts"
import { useChatCtx } from "../chat-context"
import { Markdown } from "../markdown"
import type { Report } from "../model/rules"

const STATUS_TONE = { done: "success", partial: "warning", blocked: "danger" } as const

export function TaskCard({ report }: { report: Report }) {
  const ctx = useChatCtx()
  return (
    <RowCard as="section" surface className="flex flex-col gap-2.5 px-4 py-3" aria-label={t("task.open")}>
      <div className={cx("flex items-center gap-2 font-medium", TONE[STATUS_TONE[report.status]])}>
        <Dot />
        {t(`task.status.${report.status}` as MessageKey)}
      </div>
      <Markdown text={report.result} />
      {report.evidence ? (
        <div>
          <p className="m-0 text-small leading-small text-fg-dim">{t("task.evidence")}</p>
          <p className="m-0 text-fg-secondary">{report.evidence}</p>
        </div>
      ) : null}
      <div>
        <Button size="sm" onPress={() => ctx.actions.openTask(report.task)}>
          <PanelRight size={16} aria-hidden />
          {t("task.open")}
        </Button>
      </div>
    </RowCard>
  )
}
