import { formatNumber, locale, t, type MessageKey } from "@zorel/i18n"
import { Segmented, SettingsGroup } from "@zorel/ui"
import { type ReactNode, useState } from "react"
import { dayMonthUtc } from "../usage/format"
import { ACTIVITY_MODES, activityGrid, type ActivityCell, type ActivityDay, type ActivityMode } from "./profile-activity-rules"

const MODE_LABEL: Record<ActivityMode, MessageKey> = {
  daily: "settings.profile.modeDaily",
  weekly: "settings.profile.modeWeekly",
  cumulative: "settings.profile.modeCumulative"
}
const MODE_HINT: Record<ActivityMode, MessageKey> = {
  daily: "settings.profile.hintDaily",
  weekly: "settings.profile.hintWeekly",
  cumulative: "settings.profile.hintCumulative"
}

// Level 0 is the empty square; the rest are one hue, stepping up.
const LEVEL = ["bg-control", "bg-series-1/30", "bg-series-1/50", "bg-series-1/75", "bg-series-1"] as const

const monthName = (day: number): string => new Intl.DateTimeFormat(locale(), { month: "short", timeZone: "UTC" }).format(day)

/** One square: its colour carries the level, its title says the day and the number behind the colour. */
function Square({ cell }: { cell: ActivityCell | null }) {
  if (!cell) return <span aria-hidden className="aspect-square" />
  return (
    <span
      title={`${dayMonthUtc(cell.day)} · ${formatNumber(cell.value)} ${t("usage.tokens")}`}
      className={`aspect-square rounded-[3px] transition-colors duration-(--dur-fast) ease-out hover:ring-1 hover:ring-fg-muted ${LEVEL[cell.level]}`}
    />
  )
}

/** The map of a year of days, weeks as columns, with the mode switch (daily, weekly, cumulative) above it and `children` under it. */
export function ProfileActivity({ days, children }: { days: readonly ActivityDay[]; children?: ReactNode }) {
  const [mode, setMode] = useState<ActivityMode>("daily")
  const { weeks, months } = activityGrid(days, mode)
  const columns = { gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }

  return (
    <SettingsGroup title={t("settings.profile.activity")} action={
      <Segmented label={t("settings.profile.activityMode")} value={mode} onChange={(id) => setMode(id as ActivityMode)}
        options={ACTIVITY_MODES.map((id) => ({ id, label: t(MODE_LABEL[id]) }))} />
    }>
      <div className="py-5">
        <div role="img" aria-label={`${t("settings.profile.activity")}: ${t(MODE_LABEL[mode])}`} className="flex flex-col gap-1.5">
          <div className="grid" style={columns} aria-hidden>
            {months.map(({ week, day }) => (
              <span key={day} className="overflow-visible whitespace-nowrap text-label text-fg-dim" style={{ gridColumn: week + 1 }}>{monthName(day)}</span>
            ))}
          </div>
          <div className="grid grid-flow-col grid-rows-7 gap-[3px]" style={{ ...columns, gridTemplateRows: "repeat(7, auto)" }}>
            {/* biome-ignore lint/suspicious/noArrayIndexKey: a fixed grid of weekday slots, positional and never reordered. */}
            {weeks.flatMap((week, w) => week.map((cell, d) => <Square key={`${w}-${d}`} cell={cell} />))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-label text-fg-dim">
          <span>{t(MODE_HINT[mode])}</span>
          <span className="flex items-center gap-1" aria-hidden>
            {t("settings.profile.less")}
            {LEVEL.map((tone) => <span key={tone} className={`size-2.5 rounded-[3px] ${tone}`} />)}
            {t("settings.profile.more")}
          </span>
        </div>
      </div>
      {children}
    </SettingsGroup>
  )
}
