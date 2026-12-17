// An account's sheet, over the page: its limits (each window with its bar, percent and when it resets); the last day's
// readings as straight lines (a reset reads as a drop); this month on it (replies, tokens and the API equivalent, as far as
// the replies say); when it was read, Read again and Manage account.
import type { ProviderAccount, UsageSample } from "@zorel/client"
import { formatAge, formatCompact, formatCost, formatPercent, t } from "@zorel/i18n"
import { Button, Chart, Dialog, IconButton, ProgressMeter, cx } from "@zorel/ui"
import { Refresh, Close } from "@zorel/icons"
import { clock, time } from "./format"
import { limitHistory } from "./model"
import { company, dayOf, knownCost, monthOf, providerLabel, tokensOf, windowParts, windowsOf , type UsageRow } from "./rules"
import { percentTone } from "./sections"

interface AccountSheetProps {
  account: ProviderAccount
  rows: readonly UsageRow[]
  history: readonly UsageSample[]
  now: number
  /** Its limits are being read now. */
  reading: boolean
  onRead: () => void
  onManage: () => void
  onClose: () => void
}

export function AccountSheet({ account, rows, history, now, reading, onRead, onManage, onClose }: AccountSheetProps) {
  const windows = windowsOf(account, now)
  const chart = limitHistory(account, windows, history, now, clock)
  const { start: month } = monthOf(now)
  const mine = rows.filter((r) => r.day >= dayOf(month) && r.accountId === account.id)
  const cost = knownCost(mine.map((r) => r.cost))
  return (
    <Dialog title={account.label} isOpen onClose={onClose} size="lg">
      <div className="zr-usage-sheet" data-testid="usage-account">
        <div className="zr-usage-sheet-head">
          <span className="zr-usage-logo zr-usage-logo-lg" aria-hidden>{providerLabel(company(account.provider)).slice(0, 1)}</span>
          <span className="zr-usage-small zr-usage-muted zr-usage-grow">{[account.identity, providerLabel(account.provider)].filter(Boolean).join(" · ")}</span>
          <IconButton icon={Close} label={t("common.close")} variant="secondary" size="sm" onPress={onClose} />
        </div>

        <div className="zr-usage-block">
          <div className="zr-usage-label">{t("usage.limits")}</div>
          {account.limitedUntil !== null && <div className="zr-usage-small zr-usage-warn">{t("failover.limitedUntil", { time: time(account.limitedUntil, now) })}</div>}
          {windows.length === 0 && <div className="zr-usage-limit zr-usage-small zr-usage-muted">{t("usage.noReading")}</div>}
          {windows.map((w) => {
            const [family, span] = windowParts(w.id)
            const crosses = w.pace.runsOutAt !== null
            return (
              <div key={w.id} className="zr-usage-limit">
                <span className="zr-usage-limit-name"><span className="zr-usage-medium">{family}</span><span className="zr-usage-small zr-usage-muted">{span}</span></span>
                <span className="zr-usage-grow"><ProgressMeter kind="limit" used={w.pace.used} crosses={crosses} label={`${family} ${formatPercent(w.pace.used)}`} /></span>
                <span className={cx("zr-usage-percent", "zr-usage-percent-" + (percentTone(w.pace.used, crosses)))}>{formatPercent(w.pace.used)}</span>
                <span className="zr-usage-small zr-usage-muted zr-usage-resets">{w.resetsAt !== null ? t("usage.resets", { time: time(w.resetsAt, now) }) : ""}</span>
              </div>
            )
          })}
        </div>

        {chart && (
          <div className="zr-usage-block">
            <div className="zr-usage-label">{t("usage.historyDay")}</div>
            <div className="zr-usage-history"><Chart label={t("usage.historyDay")} labels={chart.labels} series={chart.series} top={100} show={(v) => formatPercent(v / 100)} straight /></div>
          </div>
        )}

        <div className="zr-usage-block">
          <div className="zr-usage-label">{t("usage.thisMonthAccount")}</div>
          <div className="zr-usage-sheet-stats">
            <SheetStat name={t("usage.replies")} value={formatCompact(mine.reduce((sum, r) => sum + r.turns, 0))} />
            <SheetStat name={t("usage.tokens")} value={formatCompact(mine.reduce((sum, r) => sum + tokensOf(r), 0))} />
            {cost !== null && <SheetStat name={t("usage.apiEquivalent")} value={formatCost(cost)} />}
          </div>
        </div>

        <div className="zr-usage-sheet-foot">
          <span className="zr-usage-small zr-usage-muted zr-usage-grow">{account.usage ? t("usage.readAgo", { age: formatAge(account.usage.readAt, now) }) : ""}</span>
          <Button variant="ghost" isDisabled={reading || !account.loggedIn} onPress={onRead}><Refresh size={16} aria-hidden />{t("usage.readAgain")}</Button>
          <Button variant="secondary" onPress={onManage}>{t("usage.manageAccount")}</Button>
        </div>
      </div>
    </Dialog>
  )
}

function SheetStat({ name, value }: { name: string; value: string }) {
  return (
    <div className="zr-usage-sheet-stat">
      <div className="zr-usage-small zr-usage-muted">{name}</div>
      <div className="zr-usage-semibold">{value}</div>
    </div>
  )
}
