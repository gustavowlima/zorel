// The range in numbers: four figures against the period before, then the days as lines by model, by agent or as one total that
// goes on to the next week (with an agent chosen, its own days by model), and one line of context.
import type { Agent } from "@zorel/client"
import { formatCompact, formatCost, formatDuration, formatPercent, t } from "@zorel/i18n"
import { Chart as ChartIcon, Chip, CommentIcon, Sigma } from "@zorel/icons"
import { Chart, ListGroup, Section, Segmented, StatStrip } from "@zorel/ui"
import { m } from "./messages"
import { change, contextLine, daysChart, type Lookup, type Metric, metricValue, showMetric, totalChart } from "./model"
import { DAY, dayOf, groupBy, knownCost, modelName, type Range, ranked, share, tokensOf, type UsageRow } from "./rules"

export type Split = "total" | "model" | "agent"

interface HeroProps {
  rows: readonly UsageRow[]
  /** The same stretch before the range. */
  before: readonly UsageRow[]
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
const sum = (rows: readonly UsageRow[], of: (row: UsageRow) => number) => rows.reduce((all, row) => all + of(row), 0)

function Figures({ rows, before, since, now, range, metric, lookup }: Omit<HeroProps, "split" | "agent" | "onSplit">) {
  // The known cost of the range: none when no reply has a price (the number then reads "—").
  const known = knownCost(rows.map((r) => r.cost))
  const turns = sum(rows, (r) => r.turns)
  const tokens = sum(rows, tokensOf)
  const total = sum(rows, (r) => metricValue(metric, r))
  const top = ranked(groupBy(rows, (r) => [r.model, modelName(r.model, lookup.models)], (r) => metricValue(metric, r)))[0]
  const compared = before.length === 0 ? undefined : range === "month" ? m("versusMonth") : m("versusDays", { count: (dayOf(now) - dayOf(since)) / DAY + 1 })
  return (
    <Section title={rangeName(range)} note={compared}>
      <StatStrip label={t("usage.totals")} items={[
        // A subscription's cost is what the same use would cost by API, not a charge: the note says so, the title explains.
        { label: t("usage.metricCost"), icon: ChartIcon, value: known === null ? "—" : formatCost(known), delta: known === null ? undefined : change(known, knownCost(before.map((r) => r.cost)) ?? 0), note: <span title={t("usage.costHint")}>{t("usage.apiEstimate")}</span> },
        { label: t("usage.tokens"), icon: Sigma, value: formatCompact(tokens), delta: change(tokens, sum(before, tokensOf)), note: t("usage.tokensInOut") },
        { label: t("usage.replies"), icon: CommentIcon, value: formatCompact(turns), delta: change(turns, sum(before, (r) => r.turns)), note: m("average", { time: formatDuration(sum(rows, (r) => r.durationMs) / Math.max(turns, 1)) }) },
        ...(top ? [{ label: m("topModel"), icon: Chip, value: top.label, note: t(metric === "cost" ? "usage.shareOfCost" : "usage.shareOfTokens", { share: formatPercent(share(top.value, total)) }) }] : [])
      ]} />
    </Section>
  )
}

export function Hero(props: HeroProps) {
  const { rows, since, now, metric, split, agent, lookup, onSplit } = props
  const metricName = metric === "cost" ? t("usage.metricCost") : t("usage.metricTokens")
  const title = agent ? t("usage.chart.agent", { metric: metricName, agent: agent.name }) : split === "total" ? t("usage.chart.total", { metric: metricName }) : split === "model" ? t("usage.chart.byModel", { metric: metricName }) : t("usage.chart.byAgent", { metric: metricName })
  const byModel = split === "model" || agent !== undefined
  const whole = split === "total" && !agent ? totalChart(rows, since, now, metric) : undefined
  const days = daysChart(rows, since, now, byModel, metric, lookup)
  // The shared chart names its lines from two up; a single one needs its name too.
  const only = !whole && days.series.length === 1 ? days.series[0] : undefined
  const ahead = whole && whole.more !== null ? `${m("ahead", { value: showMetric(metric, whole.more) })} · ` : ""
  return (
    <>
      <Figures {...props} />
      <ListGroup title={title} action={
        // With one agent chosen the days are by model alone: there is nothing to split.
        agent === undefined && (
          <Segmented
            label={t("usage.splitBy")}
            value={split}
            options={[{ id: "model", label: t("usage.byModel") }, { id: "agent", label: t("usage.byAgent") }, { id: "total", label: t("usage.total") }]}
            onChange={(id) => onSplit(id as Split)}
          />
        )
      }>
        <div className="zr-usage-plot">
          <div className="zr-usage-chart">
            {whole ? (
              <Chart label={title} labels={whole.labels} series={[{ name: metricName, color: "var(--color-past)", values: whole.values }]} top={whole.top} show={(v) => showMetric(metric, v)} mark={whole.mark} forecast={whole.forecast} />
            ) : <Chart label={title} labels={days.labels} series={days.series} top={days.top} show={(v) => showMetric(metric, v)} mark={days.mark} total={t("usage.total")} />}
          </div>
          {only && <div className="ms-15 flex items-center gap-1.5 text-small text-fg-muted"><span className="zr-usage-dot" style={{ background: only.color }} aria-hidden />{only.name}</div>}
          <p className="zr-usage-small zr-usage-muted m-0">{ahead}{contextLine(rows, metric, sum(rows, (r) => metricValue(metric, r)))}</p>
        </div>
      </ListGroup>
    </>
  )
}
