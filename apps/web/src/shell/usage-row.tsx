// The signed-in AIs at the sidebar's foot, one hexagon each (its limits around its logo), the one closest to a limit first. In one
// line, with arrows when they do not fit; in a column when the sidebar is folded. Hovering says the numbers, a press opens Usage.
import { t } from "@zorel/i18n"
import { Button, ScrollRow, Tooltip, cx, hexagon } from "@zorel/ui"
import { useEffect } from "react"
import type { ProviderAccount } from "@zorel/client"
import { engine } from "../engine"
import { useResource } from "../state/resource"
import { defineMessages } from "../state/messages"
import { headWindow, windowLabel, windowMinutes, windowsOf, type LimitWindow } from "../screens/usage/rules"
import { LimitRings, colorOf, type Limit, type Tone } from "./limit-rings"

const m = defineMessages({
  en: { left: "{left}% left", renews: "renews in {time}", back: "Previous AIs", forward: "More AIs" },
  "pt-BR": { left: "{left}% restante", renews: "renova em {time}", back: "IAs anteriores", forward: "Mais IAs" }
})

/** A span of time in the biggest unit that reads well: 12 min, 3 h, 2 d. */
const spanText = (ms: number): string => {
  const min = Math.max(1, Math.round(ms / 60_000))
  return min < 60 ? `${min} min` : min < 2880 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`
}

/** How worried to be about a window, at the Usage screen's marks (`percentTone`). By what was used only: the forecast is that screen's. */
export const toneOf = (w: LimitWindow): Tone => (w.pace.used >= 0.8 ? "critical" : w.pace.used >= 0.6 ? "warning" : "ok")

export interface AccountRow {
  account: ProviderAccount
  windows: LimitWindow[]
  /** The fullest window. */
  worst: LimitWindow | undefined
}

/** Signed-in accounts, the one most at risk first. */
export function rowsOf(accounts: readonly ProviderAccount[], now: number): AccountRow[] {
  return accounts
    .filter((a) => a.loggedIn)
    .map((account) => {
      const windows = windowsOf(account, now)
      return { account, windows, worst: headWindow(windows) }
    })
    .sort((a, b) => (b.worst?.pace.used ?? -1) - (a.worst?.pace.used ?? -1))
}

/** The limits worth a ring: the plan's own always, one scoped to a model only once it was used (all of them if that leaves none). */
const worthShowing = (windows: LimitWindow[]): LimitWindow[] => {
  const kept = windows.filter((w) => !w.id.includes(":") || w.usedPercent > 0)
  return kept.length > 0 ? kept : windows
}

const WEEK = 10_080
/** The limits by what they cover: the plan (""), or one family of models when the provider counts each apart ("10080m:Gemini"). The longest comes first: it is the outer ring. */
export function plansOf(windows: LimitWindow[]): [string, LimitWindow[]][] {
  const plans = new Map<string, LimitWindow[]>()
  for (const w of worthShowing(windows)) {
    const family = /^\d+m:(.+)$/.exec(w.id)?.[1] ?? ""
    plans.set(family, [...(plans.get(family) ?? []), w])
  }
  // A model's own limit says no length: it is counted by the week.
  return [...plans].map(([family, of]) => [family, of.sort((a, b) => (windowMinutes(b.id) ?? WEEK) - (windowMinutes(a.id) ?? WEEK))])
}

const limitOf = (w: LimitWindow, family: string, now: number): Limit => ({
  id: w.id,
  label: windowLabel(family ? w.id.split(":")[0]! : w.id),
  left: Math.round(Math.max(100 - w.usedPercent, 0)),
  tone: toneOf(w),
  renews: w.resetsAt !== null && w.resetsAt > now ? m("renews", { time: spanText(w.resetsAt - now) }) : null
})

interface Plan {
  family: string
  limits: Limit[]
}

/** What the hexagon stands for, in words: the account, then a line per limit in its ring's colour. */
function Detail({ account, plans }: { account: ProviderAccount; plans: Plan[] }) {
  return (
    <div className="flex flex-col gap-2.5 p-1.5">
      <p className="m-0 max-w-72 truncate text-small font-medium text-fg">{nameOf(account)}</p>
      {plans.length === 0 && <p className="m-0 text-small">{account.kind === "api-key" ? t("nav.usageKey") : t("nav.usageNoLimits")}</p>}
      {plans.map(({ family, limits }) => (
        <div key={family} className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-x-2 gap-y-1.5">
          {family && <p className="col-span-4 m-0 text-label leading-label text-fg-muted">{family}</p>}
          {limits.map((limit) => (
            <div key={limit.id} className="contents">
              <svg viewBox="0 0 100 100" className={cx("size-2.5 fill-current", colorOf(limit))} aria-hidden><polygon points={hexagon(50)} /></svg>
              <span>{limit.label}</span>
              <span className={cx("pl-4 text-right font-semibold tabular-nums", limit.tone === "critical" ? "text-danger" : "text-fg")}>{m("left", { left: limit.left })}</span>
              <span className="pl-2 text-right text-fg-muted">{limit.renews}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

const nameOf = (account: ProviderAccount) => [account.label, account.identity].filter(Boolean).join(" · ")

function Account({ row: { account, windows, worst }, onHover, onPress }: { row: AccountRow; onHover: () => void; onPress: () => void }) {
  const now = Date.now()
  const plans = plansOf(windows).map(([family, of]): Plan => ({ family, limits: of.map((w) => limitOf(w, family, now)) }))
  // An AI that counts families of models apart shows the one closest to its limit.
  const shown = plans.find((p) => p.limits.some((l) => l.id === worst?.id)) ?? plans[0]
  const said = plans.flatMap((p) => p.limits.map((l) => [p.family, l.label, m("left", { left: l.left })].filter(Boolean).join(" ")))
  return (
    <Tooltip delay={150} text={<Detail account={account} plans={plans} />}>
      <Button variant="ghost" className="size-9 flex-none p-0!" aria-label={[t("nav.usage"), nameOf(account), ...said].join(", ")} onHoverStart={onHover} onPress={onPress}>
        <LimitRings provider={account.provider} limits={shown?.limits ?? []} className="size-8" />
      </Button>
    </Tooltip>
  )
}

/** The signed-in accounts with their limits; `read` asks the engine again for some of them. */
export function useUsageRows() {
  const accounts = useResource(() => engine.usage.accounts(), ["agents"])
  const rows = accounts.state.kind === "ready" ? rowsOf(accounts.state.data, Date.now()) : []
  /** Reads what is older than the engine's cache: a turn's notice only ever brings one window (the weekly, without the 5 hours). */
  const read = async (ids: string[]) => {
    await Promise.all(ids.map((id) => engine.usage.readLimits(id, false).catch((e: unknown) => console.warn("usage: limits not read", e))))
    accounts.reload()
  }
  const some = rows.length > 0
  // Once, when the accounts are first known; hovering reads again.
  useEffect(() => {
    if (some) void read(rows.map((r) => r.account.id))
  }, [some])

  return { rows, read }
}

export function UsageRow({ rows, read, folded, onOpen }: ReturnType<typeof useUsageRows> & { folded: boolean; onOpen: () => void }) {
  const hives = rows.map((row) => <Account key={row.account.id} row={row} onHover={() => void read([row.account.id])} onPress={onOpen} />)
  if (folded) return <div className="flex max-h-[30vh] flex-none mb-2 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]">{hives}</div>
  return <ScrollRow labels={{ back: m("back"), forward: m("forward") }} className="w-full flex-none mb-2 [&_.zr-scrollrow-inner]:gap-1">{hives}</ScrollRow>
}
