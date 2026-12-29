// The context meter beside the model in the message box (context.rs): a ring with how full the next turn's context is (the
// warning tone from 80%), opening a popover with the parts Zorel puts in it against the model's window, the free room, what
// the last reply read, when Zorel compacts on its own, and two ways out: compact now or start a new chat. The server
// estimates the numbers; the screen reads them on open and after each turn.
import { formatCompact, formatPercent, t, type MessageKey } from "@zorel/i18n"
import { Collapse, Pencil } from "@zorel/icons"
import { useCallback, useEffect, useState } from "react"
import { Button as AriaButton } from "react-aria-components"
import { engine } from "../../engine"
import type { ContextUsage } from "./types"
import { Popover, cx } from "@zorel/ui"
import { TONE } from "./ui"

const ALERT = 0.8
const PART_COLOR: Record<string, string> = {
  instructions: "var(--color-series-1)",
  memories: "var(--color-series-3)",
  skills: "var(--color-series-7)",
  summary: "var(--color-series-4)",
  messages: "var(--color-text-secondary)"
}

const PART_ROW = "flex items-center gap-2.5"
const DOT = "size-2 rounded-full bg-control"
const ACTION = "flex h-(--nav-h) cursor-default phone:h-12 phone:text-body items-center gap-2 rounded-row bg-transparent px-2 text-left text-fg [font:inherit] hover:bg-control"

const ratioOf = (usage: ContextUsage): number | undefined => (usage.windowTokens && usage.windowTokens > 0 ? Math.min(1, usage.usedTokens / usage.windowTokens) : undefined)

/** The context, read now and again when `turns` changes (a turn ended or began). Null until read. */
export function useContextUsage(chatId: string, turns: string): { usage: ContextUsage | undefined; reload: () => void } {
  const [usage, setUsage] = useState<ContextUsage>()
  const reload = useCallback(() => {
    engine.chats.context(chatId).then(setUsage, (error: unknown) => console.error("context", error))
  }, [chatId])
  useEffect(() => {
    setUsage(undefined)
  }, [chatId])
  useEffect(reload, [reload, turns])
  return { usage, reload }
}

/** The integer percent inside the ring: 1 (not 0) while anything is used, 99 (not 100) until the window is really full. */
export function percentOf(usage: ContextUsage): number | undefined {
  const ratio = ratioOf(usage)
  if (ratio === undefined) return undefined
  const whole = Math.round(ratio * 100)
  if (usage.usedTokens <= 0) return 0
  return Math.min(usage.windowTokens !== null && usage.usedTokens >= usage.windowTokens ? 100 : 99, Math.max(1, whole))
}

/** The same in words for a menu row; tokens when the model's window is unknown. */
export function usedOf(usage: ContextUsage): string {
  const percent = percentOf(usage)
  return percent === undefined ? formatCompact(usage.usedTokens) : formatPercent(percent / 100)
}

function Ring({ ratio, percent, warn }: { ratio: number; percent: number | undefined; warn: boolean }) {
  const r = 11
  const c = 2 * Math.PI * r
  return (
    <span className={cx("relative inline-grid size-6.5 place-items-center", warn ? "text-warning" : "text-fg-muted")} data-testid="context-ring" data-warn={warn} aria-hidden>
      <svg width="26" height="26" viewBox="0 0 26 26" className="absolute inset-0" aria-hidden>
        <circle cx="13" cy="13" r={r} fill="none" stroke="var(--color-control-active)" strokeWidth="2" />
        <circle cx="13" cy="13" r={r} fill="none" stroke={warn ? "var(--color-warning)" : "var(--color-text-muted)"} strokeWidth="2" strokeLinecap="round" strokeDasharray={`${c * ratio} ${c}`} transform="rotate(-90 13 13)" />
      </svg>
      {/* 9px keeps "100" inside the ring; the ring box is fixed, so 1, 2 or 3 digits never move the row */}
      {percent !== undefined ? <b className="relative text-[9px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{percent}</b> : null}
    </span>
  )
}

export function ContextMeter({ usage, reload, onCompact, onNewChat, isOpen, onOpenChange }: { usage: ContextUsage | undefined; reload: () => void; onCompact: () => void; onNewChat: () => void; isOpen?: boolean; onOpenChange?: (open: boolean) => void }) {
  const [own, setOwn] = useState(false)
  const open = isOpen ?? own
  const setOpen = (next: boolean) => (setOwn(next), onOpenChange?.(next))
  useEffect(() => {
    if (isOpen) reload()
  }, [isOpen])
  const ratio = usage ? ratioOf(usage) : undefined
  const label = !usage ? t("context.title") : ratio !== undefined ? t("context.used", { percent: formatPercent(ratio) }) : t("context.tokensOnly", { tokens: formatCompact(usage.usedTokens) })
  const name = label === t("context.title") ? label : `${t("context.title")} · ${label}`
  return (
    <Popover
      label={t("context.title")}
      placement="top end"
      className="w-80"
      isOpen={open}
      onOpenChange={(next) => (setOpen(next), next && reload())}
      trigger={
        <AriaButton className="inline-flex cursor-default rounded-full bg-transparent p-px data-[hovered]:bg-hover" aria-label={name}>
          <Ring ratio={ratio ?? 0} percent={usage ? percentOf(usage) : undefined} warn={(ratio ?? 0) >= ALERT} />
        </AriaButton>
      }
    >
      {usage ? <Details usage={usage} onCompact={() => (setOpen(false), onCompact())} onNewChat={() => (setOpen(false), onNewChat())} /> : <p className={cx("m-0", TONE.muted)}>{t("context.reading")}</p>}
    </Popover>
  )
}

function Details({ usage, onCompact, onNewChat }: { usage: ContextUsage; onCompact: () => void; onNewChat: () => void }) {
  const ratio = ratioOf(usage)
  const total = Math.max(1, usage.windowTokens ?? usage.usedTokens)
  const parts = usage.parts.filter((p) => p.tokens > 0)
  const free = usage.windowTokens === null ? undefined : Math.max(0, usage.windowTokens - usage.usedTokens)
  return (
    <>
      <div className="flex items-baseline justify-between">
        <strong className="font-medium">{t("context.title")}</strong>
        {ratio !== undefined ? <span className={ratio >= ALERT ? TONE.warning : TONE.muted}>{t("context.used", { percent: formatPercent(ratio) })}</span> : null}
      </div>
      <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-control" aria-hidden>
        {parts.map((p) => <span key={p.id} className="min-w-1 rounded-full" style={{ width: `${(p.tokens / total) * 100}%`, background: PART_COLOR[p.id] }} />)}
      </div>
      <p className={cx("m-0", TONE.muted)}>{usage.windowTokens === null ? t("context.windowUnknown", { used: formatCompact(usage.usedTokens) }) : t("context.ofWindow", { used: formatCompact(usage.usedTokens), window: formatCompact(usage.windowTokens) })}</p>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {parts.map((p) => (
          <li key={p.id} className={PART_ROW}><i className={DOT} style={{ background: PART_COLOR[p.id] }} aria-hidden /><span className="flex-1 text-fg-secondary">{t(`context.parts.${p.id}` as MessageKey)}</span><span className="tabular-nums">{formatCompact(p.tokens)}</span></li>
        ))}
        {free !== undefined ? <li className={PART_ROW}><i className={DOT} aria-hidden /><span className="flex-1 text-fg-secondary">{t("context.free")}</span><span className="tabular-nums">{formatCompact(free)}</span></li> : null}
      </ul>
      {usage.lastInputTokens !== null ? <p className={cx("m-0", TONE.secondary)}>{t("context.lastRead", { tokens: formatCompact(usage.lastInputTokens) })}</p> : null}
      <p className={cx("m-0", TONE.muted)}>{`${t("context.autoCompact", { after: usage.compactAfter, now: usage.messagesSinceSummary })} ${t("context.estimate")}`}</p>
      <div className="flex flex-col border-t border-border pt-1">
        <button type="button" className={ACTION} onClick={onCompact}><Collapse size={16} aria-hidden />{t("context.compactNow")}</button>
        <button type="button" className={ACTION} onClick={onNewChat}><Pencil size={16} aria-hidden />{t("context.newChat")}</button>
      </div>
    </>
  )
}
