// One run as a row: its outcome, summary, when and how it started (apps/desktop routines/runs.rs run_row).
import { formatCost, formatTime, t } from "@zorel/i18n"
import { ChevronRight } from "@zorel/icons"
import { runBroke } from "../../shell/rules"
import { tk } from "./i18n"
import { cx } from "@zorel/ui"
import { Dot, Lines } from "./parts"
import { toldOf } from "./week"
import type { Run } from "./data"

/** The run's title and its meta line: what it says, and when, how and at what cost it ran. */
function runWords(run: Run, now: number): { title: string; meta: string } {
  const state = run.state === "queued" ? t("routines.runs.queued") : run.state === "running" ? t("routines.runs.running") : undefined
  const broke = runBroke(run.summary)
  const title = broke ? [t(`routines.runs.${broke.how}`), broke.detail].filter(Boolean).join(": ") : run.summary || (run.outcome ? tk(`routines.runs.outcome.${run.outcome}`) : state) || ""
  const told = toldOf(run)
  const toldWords = told.kind === "refused" ? t("routines.runs.refused") : told.kind === "note" ? told.note : told.kind === "held" ? t("routines.runs.held") : told.kind === "told" ? t("routines.runs.told") : undefined
  const meta = [
    formatTime(run.createdAt, now),
    tk(`routines.runs.trigger.${run.trigger}`),
    state !== title ? state : undefined,
    toldWords,
    run.triageTokens > 0 ? t("routines.runs.tokens", { count: run.triageTokens }) : undefined,
    run.cost && run.cost > 0 ? formatCost(run.cost) : undefined
  ].filter(Boolean).join(" · ")
  return { title, meta }
}

const RUN = "flex w-full items-center gap-3 rounded-row border-0 bg-transparent px-3 py-2.5 text-start text-inherit [font:inherit]"

/** `onOpen`: what pressing it does (its steps, or the reply in its chat); none for a row that only tells. */
export function RunRow({ run, now, onOpen }: { run: Run; now: number; onOpen?: () => void }) {
  const { title, meta } = runWords(run, now)
  // Meaning is in the word, never in the colour alone: the outcome is also in the row's text and name.
  const body = (
    <>
      <Dot outcome={run.outcome} />
      <Lines>
        <span className={cx("min-w-0 truncate", runBroke(run.summary) && "text-danger")}>{title}</span>
        <span className="min-w-0 truncate text-small text-fg-muted">{meta}</span>
      </Lines>
      {onOpen && <ChevronRight size={16} aria-hidden />}
    </>
  )
  return onOpen ? (
    <button type="button" className={cx(RUN, "hover:bg-control")} aria-label={`${title} · ${meta}`} onClick={onOpen}>{body}</button>
  ) : (
    <div className={RUN}>{body}</div>
  )
}
