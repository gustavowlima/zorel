import type { WebProfile } from "@zorel/client"
import { formatCompact, formatCost, formatDuration, formatNumber, t } from "@zorel/i18n"
import { Calendar, Chart, ChevronRight, CommentIcon, Sigma } from "@zorel/icons"
import { Section, StatStrip, buttonStyles, cx } from "@zorel/ui"
import { Link } from "react-router"
import { ProfileActivity } from "./profile-activity"

const days = (count: number | undefined): string => t("settings.profile.streakDays", { count: count ?? 0 })

/** A year of use: the four totals that matter at a glance, then the map of every day with its records. */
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
  const facts: Array<[string, string]> = [
    [t("settings.profile.statPeak"), formatCompact(usage.peakTokens ?? 0)],
    [t("settings.profile.statLongest"), (usage.longestTurnMs ?? 0) > 0 ? formatDuration(usage.longestTurnMs) : "–"],
    [t("settings.profile.statLongestStreak"), days(usage.longestStreak)],
    [t("settings.profile.statStreak"), days(usage.currentStreak)]
  ]
  return (
    <>
      <Section title={t("settings.profile.usage")} action={<Link to="/usage" className={cx(buttonStyles({ variant: "ghost", size: "sm" }), "-mr-2")}>{t("usage.title")}<ChevronRight size={14} aria-hidden /></Link>}>
        <div data-anchor={t("settings.profile.usage")}>
          <StatStrip label={t("settings.profile.usage")} items={[
            { label: t("settings.profile.statTokens"), icon: Sigma, value: formatCompact(usage.tokens) },
            { label: t("settings.profile.estimatedCost"), icon: Chart, value: cost, ...(usage.unpricedTokens > 0 && { note: t("usage.unpricedTokens", { tokens: formatCompact(usage.unpricedTokens) }) }) },
            { label: t("settings.profile.replies"), icon: CommentIcon, value: formatNumber(usage.replies) },
            { label: t("settings.profile.activeDays"), icon: Calendar, value: formatNumber(usage.activeDays ?? 0) }
          ]} />
        </div>
      </Section>
      <ProfileActivity days={usage.days ?? []}>
        <dl className="m-0 grid grid-cols-4 gap-x-5 gap-y-4 py-4 max-[640px]:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label} className="flex min-w-0 flex-col gap-0.5"><dt className="text-small leading-small text-fg-muted">{label}</dt><dd className="m-0 text-body font-semibold">{value}</dd></div>
          ))}
        </dl>
      </ProfileActivity>
    </>
  )
}
