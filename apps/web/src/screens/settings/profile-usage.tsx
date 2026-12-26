import type { WebProfile } from "@zorel/client"
import { formatCompact, formatCost, formatDuration, formatNumber, t } from "@zorel/i18n"
import { StatStrip } from "@zorel/ui"
import { ProfileActivity } from "./profile-activity"

const days = (count: number | undefined): string => t("settings.profile.streakDays", { count: count ?? 0 })

/** A year of use: the totals that matter at a glance, the map of every day, and what the replies cost. */
export function ProfileUsage({ usage }: { usage: WebProfile["usage"] }) {
  // Nothing recorded yet: one calm note, not a row of zeros.
  if (!(usage.tokens > 0))
    return (
      <section data-anchor={t("settings.profile.usage")} className="flex flex-col items-center gap-1 rounded-block border border-border px-6 py-8 text-center">
        <h3 className="m-0 text-body font-semibold">{t("settings.profile.noUsageTitle")}</h3>
        <p className="m-0 max-w-md text-small text-fg-muted">{t("settings.profile.noUsage")}</p>
      </section>
    )
  const cost = usage.estimatedCost === null ? t("settings.profile.noEstimate") : formatCost(usage.estimatedCost)
  return (
    <section data-anchor={t("settings.profile.usage")} className="flex flex-col gap-4">
      <StatStrip
        label={t("settings.profile.usage")}
        // A name that wraps to two lines must not lift its figure off the others' line.
        className="[&>.zr-stat]:justify-end"
        items={[
          { label: t("settings.profile.statTokens"), value: formatCompact(usage.tokens) },
          { label: t("settings.profile.statPeak"), value: formatCompact(usage.peakTokens ?? 0) },
          { label: t("settings.profile.statLongest"), value: (usage.longestTurnMs ?? 0) > 0 ? formatDuration(usage.longestTurnMs) : "–" },
          { label: t("settings.profile.statLongestStreak"), value: days(usage.longestStreak) },
          { label: t("settings.profile.statStreak"), value: days(usage.currentStreak) }
        ]}
      />
      <ProfileActivity days={usage.days ?? []} />
      <StatStrip
        label={t("settings.profile.estimatedCost")}
        items={[
          { label: t("settings.profile.activeDays"), value: formatNumber(usage.activeDays ?? 0) },
          { label: t("settings.profile.replies"), value: formatNumber(usage.replies) },
          { label: usage.unpricedTokens > 0 ? `${t("settings.profile.estimatedCost")} · ${t("usage.unpricedTokens", { tokens: formatCompact(usage.unpricedTokens) })}` : t("settings.profile.estimatedCost"), value: cost }
        ]}
      />
    </section>
  )
}
