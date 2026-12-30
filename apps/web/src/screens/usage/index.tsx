// Usage (ARCHITECTURE §10.2): what the agents consumed, from Zorel's own records; ported from the GPUI client's
// screens/usage.rs (the owner's approved prototype, 2026-11-17). The strip holds the agent, the metric (cost or tokens) and
// the range (this month, 7 or 30 days; a select when the page is narrow). The page, top to bottom: the range in four figures
// against the period before, its days as lines, the subscriptions (what is left and until when), by agent, by model, by
// project, the most expensive replies. Subscriptions show the API equivalent, not a charge.
import { t } from "@zorel/i18n"
import { Button, Card, Page, Segmented, Select, Skeleton, cx, usePhone } from "@zorel/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { TopBar } from "../../shell/top-bar"
import { useResource } from "../../state/resource"
import { AccountSheet } from "./account-sheet"
import { UsageEmpty } from "./empty"
import { loadUsage, rangeLabel, useNarrow } from "./load"
import { Hero, type Split } from "./hero"
import { agentOf, lookupOf, type Metric } from "./model"
import { ByAgent, ByModel, ByProject, Subscriptions, TopTurns } from "./sections"
import { dayOf, previous, RANGES, scoped, startOf, type Range } from "./rules"
import "./usage.css"
import { agentOptions } from "../../components/agent-options"

export default function Usage() {
  const [metric, setMetric] = useState<Metric>("cost")
  const [range, setRange] = useState<Range>("month")
  const [split, setSplit] = useState<Split>("model")
  // Only this agent's replies (its page opens Usage this way); null: every agent.
  const [agentId, setAgentId] = useState<string | null>(null)
  const [reading, setReading] = useState<string[]>([])
  const [sheet, setSheet] = useState<string | null>(null)
  const page = useRef<HTMLElement>(null)
  const narrow = useNarrow(page)
  const phone = usePhone()
  const navigate = useNavigate()
  const { state, reload } = useResource(() => loadUsage(range), ["agents", "projects", "chats"], `usage:${range}`)

  /** Reads subscriptions' limits again: one account (its sheet's button, fresh), or on open every signed-in subscription (the engine keeps a reading for four minutes). One at a time; the accounts are read again after. */
  const readLimits = useCallback(
    async (ids: string[], fresh: boolean) => {
      if (ids.length === 0) return
      setReading((now) => [...now, ...ids])
      for (const id of ids) {
        try {
          await engine.usage.readLimits(id, fresh)
        } catch (error) {
          console.error("limits:", error)
        }
      }
      setReading((now) => now.filter((id) => !ids.includes(id)))
      reload()
    },
    [reload]
  )

  const opened = useRef(false)
  const accounts = state.kind === "ready" && !state.reloading ? state.data.accounts : undefined
  useEffect(() => {
    if (opened.current || !accounts) return
    opened.current = true
    void readLimits(accounts.filter((a) => a.loggedIn && a.kind === "subscription").map((a) => a.id), false)
  }, [accounts, readLimits])

  const manage = (provider?: string) => navigate(provider ? `/settings/providers?provider=${encodeURIComponent(provider)}` : "/settings/providers")

  let body: React.ReactNode
  let strip: React.ReactNode = null
  if (state.kind === "loading") {
    body = (
      <div className="zr-usage-loading">
        <Skeleton rows={1} label={t("common.loading")} className="zr-usage-skeleton zr-usage-skeleton-tall" />
        <div className="zr-usage-skeleton" aria-hidden><span className="zr-skel" /></div>
      </div>
    )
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
    const lookup = lookupOf(data, scoped(data.rows, since, null))
    const rows = scoped(data.rows, since, agentId)
    const turns = rows.reduce((sum, r) => sum + r.turns, 0)
    const subscriptions = <Subscriptions accounts={data.accounts} now={now} onOpen={setSheet} onManage={() => manage()} />
    // The agents that have replies in the range, and "All agents" first.
    const withReplies = data.agents.filter((a) => data.rows.some((r) => r.agentId === a.id && r.day >= dayOf(since)))
    strip = (
      <div className="zr-usage-strip">
        {/* A phone has no room for the three: the agent is picked by a tap in "By agent" below. */}
        {(!phone || agentId !== null) && <Select variant="filter" label={t("usage.byAgent")} value={agentId ?? "all"} onChange={(id) => setAgentId(id === "all" ? null : id)} options={[{ id: "all", label: t("usage.allAgents") }, ...agentOptions(withReplies, data.agents)]} />}
        <Segmented label={t("usage.metric")} value={metric} onChange={(id) => setMetric(id as Metric)} options={[{ id: "cost", label: t("usage.metricCost") }, { id: "tokens", label: t("usage.metricTokens") }]} />
        {/* Narrow, the range is a select: three tabs beside the agent overflow the strip. */}
        {narrow ? (
          <Select variant="filter" label={t("usage.range")} value={range} onChange={(id) => setRange(id as Range)} options={RANGES.map((r) => ({ id: r, label: rangeLabel(r) }))} />
        ) : (
          <Segmented label={t("usage.range")} value={range} onChange={(id) => setRange(id as Range)} options={RANGES.map((r) => ({ id: r, label: rangeLabel(r) }))} />
        )}
      </div>
    )
    const account = sheet === null ? undefined : data.accounts.find((a) => a.id === sheet)
    body = (
      <>
        {turns === 0 ? (
          <>
            {subscriptions}
            <UsageEmpty rows={data.rows} range={range} now={now} agentId={agentId} connected={data.connected} onAllAgents={() => setAgentId(null)} onRange={setRange} onConnect={() => manage()} onStart={() => navigate("/")} />
          </>
        ) : (
          <>
            <Hero rows={rows} before={previous(data.rows, range, now, agentId)} since={since} now={now} range={range} metric={metric} split={split} agent={agentId === null ? undefined : agentOf(data.agents, agentId)} lookup={lookup} onSplit={(next) => { setSplit(next); setAgentId(null) }} />
            {subscriptions}
            <ByAgent rows={rows} all={data.rows} metric={metric} now={now} lookup={lookup} chosen={agentId} onPick={setAgentId} />
            <ByModel rows={rows} metric={metric} lookup={lookup} narrow={narrow} />
            <ByProject rows={rows} metric={metric} lookup={lookup} narrow={narrow} />
            <TopTurns turns={data.top} now={now} narrow={narrow} lookup={lookup} onOpen={(id) => navigate(`/chat/${id}`)} />
          </>
        )}
        {account && (
          <AccountSheet
            account={account}
            rows={data.rows}
            history={data.history}
            now={now}
            reading={reading.includes(account.id)}
            onRead={() => void readLimits([account.id], true)}
            onManage={() => { setSheet(null); manage(account.provider) }}
            onClose={() => setSheet(null)}
          />
        )}
      </>
    )
  }

  return (
    <Page list ref={page} className={cx("zr-usage", narrow && "zr-usage-narrow")} aria-label={t("usage.title")}>
      {/* Title and strip in the top bar, as in the design (which drops the subtitle). */}
      <TopBar title={t("usage.title")}>{strip}</TopBar>
      {body}
    </Page>
  )
}

