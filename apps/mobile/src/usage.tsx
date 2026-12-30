import { formatAge, formatCompact, formatCost, formatPercent, locale, t } from "@zorel/i18n"
import { groupBy, knownCost, LIMIT_ALERT, modelName, paceOver, periodPace, periodSpan, RANGES, ranked, scoped, startOf, subscriptionsInOrder, tokensOf, windowLabel, type Range } from "@zorel/ui/usage"
import { useState } from "react"
import { StyleSheet, View } from "react-native"
import Svg, { Circle } from "react-native-svg"
import { PlaceGate } from "./chats"
import { useLink } from "./link"
import { BackTop } from "./nav"
import { PlaceScreen, PlaceScroll } from "./place-scroll"
import { listAccounts, listModels, listUsage, statusOf } from "./server"
import { color, space } from "./theme"
import { Segments } from "./ui-controls"
import { Empty, Notice, SkeletonRows } from "./ui-feedback"
import { Card, Row, Section } from "./ui-lists"
import { useLoad } from "./use-load"

export default function UsageScreen() {
  return <PlaceGate><Usage /></PlaceGate>
}

function Usage() {
  const { agents } = useLink()
  const [range, setRange] = useState<Range>("month")
  const [metric, setMetric] = useState<"cost" | "tokens">("tokens")
  const usage = useLoad((d) => listUsage(d).catch((error: unknown) => {
    if (statusOf(error) === 403) return null
    throw error
  }), [], { focus: true })
  const accounts = useLoad(listAccounts, [], { focus: true })
  const models = useLoad(listModels, [], { focus: true })
  const now = Date.now()
  const rows = scoped(usage.data ?? [], startOf(range, now), null)
  const total = rows.reduce((sum, row) => sum + tokensOf(row), 0)
  const cost = knownCost(rows.map((row) => row.cost))
  const value = metric === "cost" ? (row: typeof rows[number]) => row.cost ?? 0 : tokensOf
  const figure = (tokens: number, cost: number | null) => metric === "tokens" ? formatCompact(tokens) : cost === null ? t("usage.unpriced") : formatCost(cost)
  const agentName = (id: string | null) => id === null ? t("usage.noAgent") : agents.find((a) => a.id === id)?.name ?? t("usage.removed")
  const byModel = ranked(groupBy(rows, (row) => [row.model, modelName(row.model, models.data ?? []) || row.model], value))
  const byAgent = ranked(groupBy(rows, (row) => [row.agentId ?? "", agentName(row.agentId)], value))
  const subscriptions = subscriptionsInOrder(accounts.data ?? [])
  const reset = (at: number) => t("usage.resets", { time: new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(at) })
  return (
    <PlaceScreen>
      <BackTop place={t("mobile.settings.title")} />
      <PlaceScroll>
        <Section title={t("mobile.usage.title")} />
        {usage.failed ? <Notice tone="danger" text={t("usage.failed")} action={{ label: t("common.retry"), onPress: usage.reload }} />
          : usage.data === undefined ? <SkeletonRows count={3} label={t("common.loading")} />
            : usage.data === null ? <Empty scene="usage" title={t("mobile.usage.admin")} />
              : <>
                <Segments value={range} onChange={setRange} items={RANGES.map((id) => ({ id, label: id === "month" ? t("usage.thisMonth") : t("usage.rangeDays", { count: Number(id) }) }))} />
                <Segments value={metric} onChange={setMetric} items={[{ id: "tokens", label: t("usage.metricTokens") }, { id: "cost", label: t("usage.metricCost") }]} />
                {rows.length ? <>
                  <Card>
                    <Row title={figure(total, cost)} sub={t(metric === "cost" ? "usage.apiEstimate" : "usage.tokensInOut")} />
                    {metric === "cost" && rows.some((row) => row.billing === "subscription") && <Row title={t("usage.subscriptionNote")} lines={3} />}
                  </Card>
                  <Section title={t("usage.byModel")} />
                  <Card divided>{byModel.map((group) => <Row key={group.key} title={group.label} sub={figure(group.tokens, group.cost)} />)}</Card>
                  <Section title={t("usage.byAgent")} />
                  <Card divided>{byAgent.map((group) => <Row key={group.key} title={group.label} sub={figure(group.tokens, group.cost)} />)}</Card>
                </> : <Empty scene="usage" title={t("usage.empty")} />}
                {agents.some((agent) => (agent.tokenBudget ?? 0) > 0) && <>
                  <Section title={t("mobile.usage.budgets")} />
                  <Card divided>
                    {agents.filter((agent) => (agent.tokenBudget ?? 0) > 0).map((agent) => {
                      const limit = agent.tokenBudget ?? 0
                      const period = agent.budgetPeriod ?? "month"
                      const span = periodSpan(period, now)
                      const used = scoped(usage.data ?? [], span.start, agent.id).reduce((sum, row) => sum + tokensOf(row), 0)
                      const pace = periodPace(used, limit, now, span)
                      return <Row key={agent.id} title={agent.name} lines={2}
                        sub={t("usage.ofLimit", { limit: formatCompact(limit), period: t(`periodWord.${period}`), share: formatPercent(pace.used) })}
                        trailing={<Ring share={pace.used} warn={paceOver(pace)} />} />
                    })}
                  </Card>
                </>}
              </>}
        <Section title={t("usage.limits")} action={{ label: t("usage.refresh"), onPress: accounts.reload }} />
        {accounts.failed ? <Notice tone="danger" text={t("common.loadFailed")} />
          : !accounts.data ? <SkeletonRows count={2} label={t("common.loading")} />
            : subscriptions.length ? subscriptions.map((account) => (
              <View key={account.id} style={styles.account}>
                <Section title={account.label} />
                <Card divided>
                  {account.limitedUntil !== null && <Row title={t("failover.limitedUntil", { time: new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(account.limitedUntil) })} />}
                  {account.usage?.windows.length ? account.usage.windows.map((window) => {
                    const share = window.usedPercent / 100
                    return <Row key={window.id} title={windowLabel(window.id)}
                      sub={[formatPercent(share), window.resetsAt !== null && reset(window.resetsAt)].filter(Boolean).join(" · ")}
                      trailing={<Ring share={share} warn={share >= LIMIT_ALERT} />} />
                  }) : <Row title={t("usage.noReading")} />}
                  {account.usage && <Row title={t("usage.readAgo", { age: formatAge(account.usage.readAt) })} />}
                </Card>
              </View>
            )) : <Empty scene="usage" title={t("usage.noReading")} />}
      </PlaceScroll>
    </PlaceScreen>
  )
}

function Ring({ share, warn }: { share: number; warn: boolean }) {
  const arc = 2 * Math.PI * 12
  return (
    <Svg width={30} height={30} viewBox="0 0 30 30" accessibilityElementsHidden>
      <Circle cx={15} cy={15} r={12} strokeWidth={3} stroke={color.controlActive} fill="none" />
      {share > 0 && <Circle cx={15} cy={15} r={12} strokeWidth={3} stroke={warn ? color.warning : color.success} fill="none" strokeDasharray={arc} strokeDashoffset={arc * (1 - Math.min(1, share))} rotation={-90} origin="15, 15" />}
    </Svg>
  )
}

const styles = StyleSheet.create({ account: { gap: space.s } })
