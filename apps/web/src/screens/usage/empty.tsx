// The Usage page with nothing to draw: an empty range, an agent without replies in it, a first use and a missing AI
// connection are told apart, each with its way out. A connection is only claimed when the accounts and models were read.
import { t } from "@zorel/i18n"
import { Button, Card, EmptyState } from "@zorel/ui"
import { scoped, startOf, type Range, type UsageRow } from "./rules"

interface UsageEmptyProps {
  /** Every row on record, of any date and agent. */
  rows: readonly UsageRow[]
  range: Range
  now: number
  agentId: string | null
  connected: boolean | null
  onAllAgents: () => void
  onRange: (range: Range) => void
  onConnect: () => void
  onStart: () => void
}

const replied = (rows: readonly UsageRow[]) => rows.some((r) => r.turns > 0)

export function UsageEmpty({ rows, range, now, agentId, connected, onAllAgents, onRange, onConnect, onStart }: UsageEmptyProps) {
  const way = (label: string, onPress: () => void) => <Button variant="secondary" onPress={onPress}>{label}</Button>
  let title = t("usage.empty")
  let hint: string | undefined
  let action: React.ReactNode
  if (agentId !== null && replied(scoped(rows, startOf(range, now), null))) {
    hint = t("usage.emptyAgentHint")
    action = way(t("usage.showAllAgents"), onAllAgents)
  } else if (connected === false) {
    if (replied(rows)) hint = t("usage.emptyNoAiNow")
    else {
      title = t("usage.emptyNoAi")
      hint = t("usage.emptyNoAiHint")
    }
    action = way(t("setupNotice.connectAi"), onConnect)
  } else if (replied(rows)) {
    hint = t("usage.emptyOlderHint")
    if (range !== "30" && replied(scoped(rows, startOf("30", now), agentId))) action = way(t("usage.showLast30"), () => onRange("30"))
  } else {
    title = t("usage.emptyFirst")
    hint = t("usage.emptyFirstHint")
    action = way(t("usage.emptyStart"), onStart)
  }
  return (
    <Card className="zr-usage-empty">
      <EmptyState scene="usage" title={title} hint={hint} action={action} />
    </Card>
  )
}
