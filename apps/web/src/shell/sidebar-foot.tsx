// The sidebar's foot (GPUI screens/sidebar_foot.rs): Usage, a popover with every signed-in account's limit windows (the
// account most at risk marks the icon), Pause / Resume all agents, and Settings. Folded, the same in a column.
import { formatTime, t } from "@zorel/i18n"
import { IconButton, Popover, ProgressMeter, Tooltip } from "@zorel/ui"
import { ChartColumn, Pause, Play, RefreshCw, Settings } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { engine } from "../engine"
import { useResource } from "../state/resource"
import { LIMIT_ALERT, windowLabel, windowsOf, type LimitWindow } from "../screens/usage/rules"
import type { ProviderAccount } from "@zorel/client"
import { defineMessages } from "../state/messages"

const m = defineMessages({
  en: { limitWarning: "A usage limit is close", limitCritical: "A usage limit is almost used up" },
  "pt-BR": { limitWarning: "Um limite de uso está perto", limitCritical: "Um limite de uso está quase no fim" }
})

/** How worried to be about a window: past 95% critical, running out early or at the alert line a warning. */
export type Tone = "ok" | "warning" | "critical"
export const toneOf = (w: LimitWindow): Tone => (w.pace.used >= 0.95 ? "critical" : w.pace.runsOutAt !== null || w.pace.used >= LIMIT_ALERT ? "warning" : "ok")

export interface AccountRow {
  account: ProviderAccount
  windows: LimitWindow[]
  /** The riskiest window that has a known length. */
  worst: LimitWindow | undefined
}

/** Signed-in accounts, the one most at risk first. */
export function rowsOf(accounts: readonly ProviderAccount[], now: number): AccountRow[] {
  return accounts
    .filter((a) => a.loggedIn)
    .map((account) => {
      const windows = windowsOf(account, now)
      const worst = windows.filter((w) => w.pace.risk !== w.pace.used || w.resetsAt !== null).reduce<LimitWindow | undefined>((top, w) => (top === undefined || w.pace.risk > top.pace.risk ? w : top), undefined)
      return { account, windows, worst }
    })
    .sort((a, b) => (b.worst?.pace.risk ?? -1) - (a.worst?.pace.risk ?? -1))
}

/** Paused state of the engine (all agents), read once and set by the button. */
export function usePaused() {
  const [paused, setPaused] = useState(false)
  const touched = useRef(false) // a press before the first read answers wins over it
  useEffect(() => {
    engine.workspaces.paused().then((p) => !touched.current && setPaused(p), (e: unknown) => console.warn("pause: could not read", e))
  }, [])
  const toggle = () => {
    touched.current = true
    const next = !paused
    setPaused(next)
    engine.workspaces.setPaused(next).catch((e: unknown) => {
      console.error("pause:", e)
      setPaused(!next)
    })
  }
  return { paused, toggle }
}

export function PauseButton({ paused, onToggle }: { paused: boolean; onToggle: () => void }) {
  const label = paused ? t("pause.resume") : t("pause.all")
  return (
    <Tooltip text={label}>
      <IconButton icon={paused ? Play : Pause} label={label} onPress={onToggle} />
    </Tooltip>
  )
}

function Windows({ row }: { row: AccountRow }) {
  if (row.windows.length === 0) return <span className="sh-usage-note">{row.account.kind === "api-key" ? t("nav.usageKey") : t("nav.usageNoLimits")}</span>
  return (
    <>
      {row.windows.map((w) => (
        <div key={w.id} className="sh-usage-window" title={w.resetsAt !== null ? t("usage.resets", { time: formatTime(w.resetsAt) }) : windowLabel(w.id)}>
          <span className="sh-usage-name">{windowLabel(w.id)}</span>
          <ProgressMeter kind="limit" used={w.pace.used} crosses={w.pace.runsOutAt !== null} label={`${windowLabel(w.id)} ${Math.round(w.pace.used * 100)}%`} />
          <span className="sh-usage-percent" data-tone={toneOf(w)}>{Math.round(w.pace.used * 100)}%</span>
        </div>
      ))}
    </>
  )
}

function UsageButton({ onSeeAll }: { onSeeAll: () => void }) {
  const accounts = useResource(() => engine.usage.accounts(), ["agents"])
  const [reading, setReading] = useState(false)
  const rows = accounts.state.kind === "ready" ? rowsOf(accounts.state.data, Date.now()) : []
  const risk = rows[0]?.worst ? toneOf(rows[0].worst) : "ok"
  const refresh = async () => {
    setReading(true)
    await Promise.all(rows.map((r) => engine.usage.readLimits(r.account.id, true).catch((e: unknown) => console.warn("usage: limits not read", e))))
    setReading(false)
    accounts.reload()
  }
  return (
    <span className="sh-usage">
      <Popover
        label={t("nav.usage")}
        trigger={
          <Tooltip text={t("nav.usage")}>
            <IconButton icon={ChartColumn} label={t("nav.usage")} />
          </Tooltip>
        }
      >
        <div className="sh-usage-head">
          <b>{t("nav.usage")}</b>
          <IconButton icon={RefreshCw} label={t("usage.refresh")} isDisabled={rows.length === 0 || reading} onPress={() => void refresh()} />
        </div>
        {accounts.state.kind === "failed" ? (
          <p role="alert" className="sh-usage-note">{t("common.loadFailed")}</p>
        ) : rows.length === 0 ? (
          <p className="sh-usage-note">{t("nav.usageNone")}</p>
        ) : (
          rows.map((row) => (
            <section key={row.account.id} className="sh-usage-account" aria-label={row.account.label}>
              <b>{row.account.label}</b>
              <Windows row={row} />
            </section>
          ))
        )}
        <button type="button" className="sh-usage-open" onClick={onSeeAll}>{t("nav.usageOpen")}</button>
      </Popover>
      {risk !== "ok" && <i className="sh-usage-risk" data-tone={risk} role="img" aria-label={risk === "critical" ? m("limitCritical") : m("limitWarning")} />}
    </span>
  )
}

export function SidebarFoot({ folded, place, paused, onTogglePause, onUsage, onSettings }: { folded: boolean; place: React.ReactNode; paused: boolean; onTogglePause: () => void; onUsage: () => void; onSettings: () => void }) {
  return (
    <div className="sh-foot">
      {place}
      <UsageButton onSeeAll={onUsage} />
      {folded && <PauseButton paused={paused} onToggle={onTogglePause} />}
      <Tooltip text={t("nav.settings")}>
        <IconButton icon={Settings} label={t("nav.settings")} onPress={onSettings} />
      </Tooltip>
    </div>
  )
}
