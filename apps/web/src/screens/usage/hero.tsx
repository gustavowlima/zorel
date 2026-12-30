// The range in one card: its total, replies, average time and tokens on one quiet line, the days as lines by model or by
// agent (with an agent chosen, its own days by model), today named on the axis, and one line of context.
import type { Agent } from "@zorel/client"
import { formatCompact, formatCost, formatDuration, t } from "@zorel/i18n"
import { Card, Chart, Section, Segmented } from "@zorel/ui"
import { type Lookup, contextLine, daysChart, totalChart, showMetric, showOrUnpriced, metricValue, type Metric } from "./model"
import { knownCost, tokensOf, type Range , type UsageRow } from "./rules"

export type Split = "total" | "model" | "agent"

interface HeroProps {
  rows: readonly UsageRow[]
  since: number
  now: number
  range: Range
  metric: Metric
  split: Split
  /** The agent the page is filtered to. */
  agent: Agent | undefined
  lookup: Lookup
  onSplit: (split: Split) => void
}

const rangeName = (range: Range) => (range === "month" ? t("usage.thisMonth") : t("usage.days", { count: Number(range) }))

export function Hero({ rows, since, now, range, metric, split, agent, lookup, onSplit }: HeroProps) {
  const total = rows.reduce((sum, r) => sum + metricValue(metric, r), 0)
  const turns = rows.reduce((sum, r) => sum + r.turns, 0)
  const tokens = rows.reduce((sum, r) => sum + tokensOf(r), 0)
  const duration = rows.reduce((sum, r) => sum + r.durationMs, 0)
  // The known cost of the range: none when no reply has a price (the number then reads "—").
  const known = knownCost(rows.map((r) => r.cost))
  const unit = metric === "cost" ? t("usage.apiEstimate") : t("usage.tokensInOut")
  const metricName = metric === "cost" ? t("usage.metricCost") : t("usage.metricTokens")
  const title = agent ? t("usage.chart.agent", { metric: metricName, agent: agent.name }) : split === "total" ? t("usage.chart.total", { metric: metricName }) : split === "model" ? t("usage.chart.byModel", { metric: metricName }) : t("usage.chart.byAgent", { metric: metricName })
  const byModel = split === "model" || agent !== undefined
  const whole = split === "total" && !agent ? totalChart(rows, since, now, metric) : undefined
  const days = daysChart(rows, since, now, byModel, metric, lookup)
  // The shared chart names its lines from two up; a single one needs its name too.
  const only = !whole && days.series.length === 1 ? days.series[0] : undefined
  // The cost's hint: a subscription's cost is what the same use would cost by API, not a charge (a native title; the text
  // also describes the number to assistive tech).
  const hint = metric === "cost" ? t("usage.costHint") : undefined
  const stats: Array<[string, string]> = [
    [t("usage.replies"), formatCompact(turns)],
    [t("usage.avgTime"), formatDuration(duration / Math.max(turns, 1))],
    metric === "cost" ? [t("usage.tokens"), formatCompact(tokens)] : [t("usage.apiEquivalent"), known === null ? "—" : formatCost(known)],
    ...(whole && whole.more !== null ? [[t("usage.ahead"), `+${showMetric(metric, whole.more)}`] as [string, string]] : [])
  ]
  return (
    <Section title={rangeName(range)} note={unit}>
      <Card className="zr-usage-hero" role="group" aria-label={t("usage.totals")}>
        <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2">
          <div className="zr-usage-total" title={hint} aria-description={hint}>{showOrUnpriced(metric, total, known)}</div>
          <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1 text-small">
            {stats.map(([label, value]) => (
              <div key={label} className="flex gap-1.5"><dt className="text-fg-muted">{label}</dt><dd className="m-0">{value}</dd></div>
            ))}
          </dl>
        </div>
        <div className="zr-usage-plot">
          <div className="zr-usage-plot-head">
            <h3 className="zr-usage-chart-title">{title}</h3>
            {/* With one agent chosen the days are by model alone: there is nothing to split. */}
            {agent === undefined && (
              <Segmented
                label={t("usage.splitBy")}
                value={split}
                options={[{ id: "total", label: t("usage.total") }, { id: "model", label: t("usage.byModel") }, { id: "agent", label: t("usage.byAgent") }]}
                onChange={(id) => onSplit(id as Split)}
              />
            )}
          </div>
          <div className="zr-usage-chart">
            {whole ? (
              <Chart label={title} labels={whole.labels} series={[{ name: metricName, color: "var(--color-past)", values: whole.values }]} top={whole.top} show={(v) => showMetric(metric, v)} mark={whole.mark} forecast={whole.forecast} />
            ) : <Chart label={title} labels={days.labels} series={days.series} top={days.top} show={(v) => showMetric(metric, v)} mark={days.mark} total={t("usage.total")} />}
          </div>
          {only && <div className="ms-15 flex items-center gap-1.5 text-small text-fg-muted"><span className="zr-usage-dot" style={{ background: only.color }} aria-hidden />{only.name}</div>}
        </div>
        <p className="zr-usage-small zr-usage-muted m-0">{contextLine(rows, metric, total)}</p>
      </Card>
    </Section>
  )
}
