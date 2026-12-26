// The hero card: the total with its range, replies, average time and tokens and one line of context, beside the days as
// lines by model or by agent (with an agent chosen, its own days by model), today named on the axis. Narrow, they stack.
import type { Agent } from "@zorel/client"
import { formatCompact, formatCost, formatDuration, t } from "@zorel/i18n"
import { Chart, Segmented, cx } from "@zorel/ui"
import { type Lookup, contextLine, daysChart, showMetric, showOrUnpriced, metricValue, type Metric } from "./model"
import { knownCost, tokensOf, type Range , type UsageRow } from "./rules"

interface HeroProps {
  rows: readonly UsageRow[]
  since: number
  now: number
  range: Range
  metric: Metric
  split: "model" | "agent"
  /** The agent the page is filtered to. */
  agent: Agent | undefined
  lookup: Lookup
  narrow: boolean
  onSplit: (split: "model" | "agent") => void
}

const rangeName = (range: Range) => (range === "month" ? t("usage.thisMonth") : t("usage.days", { count: Number(range) }))

export function Hero({ rows, since, now, range, metric, split, agent, lookup, narrow, onSplit }: HeroProps) {
  const total = rows.reduce((sum, r) => sum + metricValue(metric, r), 0)
  const turns = rows.reduce((sum, r) => sum + r.turns, 0)
  const tokens = rows.reduce((sum, r) => sum + tokensOf(r), 0)
  const duration = rows.reduce((sum, r) => sum + r.durationMs, 0)
  // The known cost of the range: none when no reply has a price (the number then reads "—").
  const known = knownCost(rows.map((r) => r.cost))
  const unit = metric === "cost" ? t("usage.apiEstimate") : t("usage.tokensInOut")
  const metricName = metric === "cost" ? t("usage.metricCost") : t("usage.metricTokens")
  const title = agent ? t("usage.chart.agent", { metric: metricName, agent: agent.name }) : split === "model" ? t("usage.chart.byModel", { metric: metricName }) : t("usage.chart.byAgent", { metric: metricName })
  const byModel = split === "model" || agent !== undefined
  const days = daysChart(rows, since, now, byModel, metric, lookup)
  // The shared chart names its lines from two up; a single one needs its name too.
  const only = days.series.length === 1 ? days.series[0] : undefined
  // The cost's hint: a subscription's cost is what the same use would cost by API, not a charge (a native title; the text
  // also describes the number to assistive tech).
  const hint = metric === "cost" ? t("usage.costHint") : undefined
  const number = (
    <div className="zr-usage-total" title={hint} aria-description={hint}>
      {showOrUnpriced(metric, total, known)}
    </div>
  )
  return (
    <section className={cx("zr-usage-hero", "zr-card", narrow && "zr-usage-stack")} aria-label={t("usage.totals")}>
      <div className="zr-usage-summary">
        <div>
          <div className="zr-usage-small">{`${rangeName(range)} · ${unit}`}</div>
          {number}
        </div>
        <div className="zr-usage-stats">
          <Stat label={t("usage.replies")} value={formatCompact(turns)} />
          <Stat label={t("usage.avgTime")} value={formatDuration(duration / Math.max(turns, 1))} />
          {metric === "cost" ? <Stat label={t("usage.tokens")} value={formatCompact(tokens)} /> : <Stat label={t("usage.apiEquivalent")} value={known === null ? "—" : formatCost(known)} />}
        </div>
        <p className="zr-usage-small zr-usage-muted">{contextLine(rows, metric, total)}</p>
      </div>
      <div className="zr-usage-plot">
        <div className="zr-usage-plot-head">
          <h3 className="zr-usage-chart-title">{title}</h3>
          {/* With one agent chosen the days are by model alone: there is nothing to split. */}
          {agent === undefined && (
            <Segmented
              label={t("usage.splitBy")}
              value={split}
              options={[{ id: "model", label: t("usage.byModel") }, { id: "agent", label: t("usage.byAgent") }]}
              onChange={(id) => onSplit(id as "model" | "agent")}
            />
          )}
        </div>
        <div className="zr-usage-chart">
          <Chart label={title} labels={days.labels} series={days.series} top={days.top} show={(v) => showMetric(metric, v)} mark={days.mark} total={t("usage.total")} />
        </div>
        {only && <div className="ms-15 flex items-center gap-1.5 text-small text-fg-secondary"><span className="zr-usage-dot" style={{ background: only.color }} aria-hidden />{only.name}</div>}
      </div>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="zr-usage-stat">
      <div className="zr-usage-label">{label}</div>
      <div className="zr-usage-stat-value">{value}</div>
    </div>
  )
}
