// An agent's Usage tab: the same figures as the Usage page, for this agent alone (the total and its days by model, by model
// beside by project, its most expensive replies), with the metric and the range. Subscriptions are the account's, so they stay on the page.
import { t } from "@zorel/i18n"
import { Button, Card, EmptyState, Segmented, Select, Skeleton } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { useResource } from "../../state/resource"
import { Hero } from "./hero"
import { loadUsage, rangeLabel, useNarrow } from "./load"
import { agentOf, type Lookup, type Metric } from "./model"
import { RANGES, scoped, startOf, type Range } from "./rules"
import { ByModel, ByProject, TopTurns } from "./sections"
import "./usage.css"

export function AgentUsage({ agentId }: { agentId: string }) {
  const [metric, setMetric] = useState<Metric>("cost")
  const [range, setRange] = useState<Range>("month")
  const box = useRef<HTMLDivElement>(null)
  const narrow = useNarrow(box)
  const navigate = useNavigate()
  const rangeRef = useRef(range)
  rangeRef.current = range
  const { state, reload } = useResource(() => loadUsage(rangeRef.current), ["agents", "projects", "chats"])
  // The most expensive replies follow the range: read again when it changes.
  const first = useRef(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `range` is not read here (loadUsage reads it through a ref); a new range is what triggers the reload.
  useEffect(() => {
    if (first.current) first.current = false
    else reload()
  }, [range, reload])

  const rangeOptions = RANGES.map((r) => ({ id: r, label: rangeLabel(r) }))
  let body: React.ReactNode
  if (state.kind === "loading") {
    body = <Skeleton rows={1} label={t("common.loading")} className="zr-usage-skeleton zr-usage-skeleton-tall" />
  } else if (state.kind === "failed") {
    body = (
      <Card className="zr-usage-failed" role="alert">
        <span>{t("usage.failed")}</span>
        <Button variant="secondary" onPress={reload}>{t("common.retry")}</Button>
      </Card>
    )
  } else {
    const { data } = state
    const now = Date.now()
    const since = startOf(range, now)
    const lookup: Lookup = { agents: data.agents, models: data.models, projects: data.projects }
    const rows = scoped(data.rows, since, agentId)
    const top = data.top.filter((turn) => turn.agentId === agentId)
    body = rows.length === 0 ? (
      <Card className="zr-usage-empty"><EmptyState scene="usage" title={t("usage.empty")} /></Card>
    ) : (
      <>
        <Hero rows={rows} since={since} now={now} range={range} metric={metric} split="model" agent={agentOf(data.agents, agentId)} lookup={lookup} narrow={narrow} onSplit={() => undefined} />
        <div className="zr-usage-pair">
          <ByModel rows={rows} metric={metric} lookup={lookup} />
          <ByProject rows={rows} metric={metric} lookup={lookup} />
        </div>
        <TopTurns turns={top} now={now} narrow={narrow} lookup={lookup} onOpen={(id) => navigate(`/chat/${id}`)} />
      </>
    )
  }
  return (
    <div ref={box} className="zr-usage-agent-tab">
      <div className="zr-usage-strip zr-usage-strip-end">
        <Segmented label={t("usage.metric")} value={metric} onChange={(id) => setMetric(id as Metric)} options={[{ id: "cost", label: t("usage.metricCost") }, { id: "tokens", label: t("usage.metricTokens") }]} />
        {narrow ? (
          <Select size="sm" label={t("usage.range")} value={range} onChange={(id) => setRange(id as Range)} options={rangeOptions} />
        ) : (
          <Segmented label={t("usage.range")} value={range} onChange={(id) => setRange(id as Range)} options={rangeOptions} />
        )}
      </div>
      {body}
    </div>
  )
}
