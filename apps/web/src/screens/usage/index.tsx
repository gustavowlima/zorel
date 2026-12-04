// Usage (ARCHITECTURE §10.2): what the agents consumed, from Zorel's own records; ported from the GPUI client's
// screens/usage.rs (the owner's approved prototype, 2026-11-17). The strip holds the agent, the metric (cost or tokens) and
// the range (this month, 7 or 30 days; a select when the page is narrow). The page, top to bottom, 40 px between sections:
// the hero (the total and the days as lines), by agent, subscriptions, by model beside by project, the most expensive
// replies. Subscriptions show the API equivalent, not a charge.
import type { Agent, ModelInfo, Project, ProviderAccount, UsageSample } from "@zorel/client"
import { t } from "@zorel/i18n"
import { BarChart3 } from "lucide-react"
import { Button, Card, EmptyState, Segmented, Select, Skeleton } from "@zorel/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { TopBar } from "../../shell/top-bar"
import { useResource } from "../../state/resource"
import { AccountSheet } from "./account-sheet"
import { Hero } from "./hero"
import { agentOf, type Lookup, type Metric, type TopTurn } from "./model"
import { ByAgent, ByModel, ByProject, Subscriptions, TopTurns } from "./sections"
import { DAY, RANGES, scoped, startOf, type Range , type UsageRow } from "./rules"
import "./usage.css"

/** Below this content width the hero stacks and the tables drop their secondary columns (the GPUI client's PAGE_W). */
const NARROW_W = 760

interface UsageData {
  rows: UsageRow[]
  top: TopTurn[]
  history: UsageSample[]
  accounts: ProviderAccount[]
  agents: Agent[]
  models: ModelInfo[]
  projects: Project[]
}

/** A list the page can do without: a failure is logged and the list reads as empty (the days are what the page is for). */
const optional = <T,>(name: string, load: Promise<readonly T[]>): Promise<readonly T[]> =>
  load.catch((error: unknown) => {
    console.error(`usage: ${name}`, error)
    return []
  })

async function loadUsage(range: Range): Promise<UsageData> {
  const since = startOf(range, Date.now())
  const [rows, top, history, accounts, agents, models, projects] = await Promise.all([
    engine.usage.days(),
    optional("top", engine.usage.top(since)),
    optional("history", engine.usage.history()),
    optional("accounts", engine.usage.accounts()),
    optional("agents", engine.usage.agents()),
    optional("models", engine.usage.models()),
    optional("projects", engine.usage.projects())
  ])
  return { rows: [...rows], top: [...top], history: [...history], accounts: [...accounts], agents: [...agents], models: [...models], projects: [...projects] }
}

/** Whether the page's own column is narrower than NARROW_W (unmeasured, as in a test, it reads as wide). */
function useNarrow(ref: React.RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      if (width > 0) setNarrow(width < NARROW_W)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  return narrow
}

export default function Usage() {
  const [metric, setMetric] = useState<Metric>("cost")
  const [range, setRange] = useState<Range>("month")
  const [split, setSplit] = useState<"model" | "agent">("model")
  // Only this agent's replies (its page opens Usage this way); null: every agent.
  const [agentId, setAgentId] = useState<string | null>(null)
  const [reading, setReading] = useState<string[]>([])
  const [sheet, setSheet] = useState<string | null>(null)
  const page = useRef<HTMLElement>(null)
  const narrow = useNarrow(page)
  const navigate = useNavigate()
  const rangeRef = useRef(range)
  rangeRef.current = range
  const { state, reload } = useResource(() => loadUsage(rangeRef.current), ["agents", "projects", "chats"])

  // The most expensive replies follow the range: read again when it changes.
  const first = useRef(true)
  useEffect(() => {
    if (first.current) first.current = false
    else reload()
  }, [range, reload])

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
  const accounts = state.kind === "ready" ? state.data.accounts : undefined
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
    const lookup: Lookup = { agents: data.agents, models: data.models, projects: data.projects }
    const rows = scoped(data.rows, since, agentId)
    const turns = rows.reduce((sum, r) => sum + r.turns, 0)
    const subscriptions = <Subscriptions accounts={data.accounts} now={now} narrow={narrow} onOpen={setSheet} onManage={() => manage()} />
    // The agents that have replies in the range, and "All agents" first.
    const withReplies = data.agents.filter((a) => data.rows.some((r) => r.agentId === a.id && r.day + DAY > since))
    strip = (
      <div className="zr-usage-strip">
        <Select size="sm" label={t("usage.byAgent")} value={agentId ?? "all"} onChange={(id) => setAgentId(id === "all" ? null : id)} options={[{ id: "all", label: t("usage.allAgents") }, ...withReplies.map((a) => ({ id: a.id, label: a.name }))]} />
        <Segmented label={t("usage.metric")} value={metric} onChange={(id) => setMetric(id as Metric)} options={[{ id: "cost", label: t("usage.metricCost") }, { id: "tokens", label: t("usage.metricTokens") }]} />
        {/* Narrow, the range is a select: three tabs beside the agent overflow the strip. */}
        {narrow ? (
          <Select size="sm" label={t("usage.range")} value={range} onChange={(id) => setRange(id as Range)} options={RANGES.map((r) => ({ id: r, label: rangeLabel(r) }))} />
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
            <Card className="zr-usage-empty"><EmptyState icon={BarChart3} title={t("usage.empty")} /></Card>
            {subscriptions}
          </>
        ) : (
          <>
            <Hero rows={rows} since={since} now={now} range={range} metric={metric} split={split} agent={agentId === null ? undefined : agentOf(data.agents, agentId)} lookup={lookup} narrow={narrow} onSplit={(next) => { setSplit(next); setAgentId(null) }} />
            <ByAgent rows={rows} all={data.rows} metric={metric} now={now} lookup={lookup} chosen={agentId} onPick={setAgentId} />
            {subscriptions}
            <div className="zr-usage-pair">
              <ByModel rows={rows} metric={metric} lookup={lookup} />
              <ByProject rows={rows} metric={metric} lookup={lookup} />
            </div>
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
    <section ref={page} className={`zr-usage${narrow ? " zr-usage-narrow" : ""}`} aria-label={t("usage.title")}>
      {/* Title and strip in the top bar, as in the design (which drops the subtitle). */}
      <TopBar title={t("usage.title")}>{strip}</TopBar>
      {body}
    </section>
  )
}

const rangeLabel = (range: Range): string => (range === "month" ? t("usage.thisMonth") : t("usage.rangeDays", { count: Number(range) }))
