// The context meter beside the model in the message box (context.rs): a ring with how full the next turn's context is (the
// warning tone from 80%), opening a popover with the parts Zorel puts in it against the model's window, the free room, what
// the last reply read, when Zorel compacts on its own, and two ways out: compact now or start a new chat. The server
// estimates the numbers; the screen reads them on open and after each turn.
import { formatCompact, formatPercent, t, type MessageKey } from "@zorel/i18n"
import { Minimize2, SquarePen } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { Button as AriaButton, Dialog, DialogTrigger, Popover } from "react-aria-components"
import { engine } from "../../engine"
import type { ContextUsage } from "./types"

const ALERT = 0.8
const PART_COLOR: Record<string, string> = {
  instructions: "var(--color-series-1)",
  memories: "var(--color-series-3)",
  skills: "var(--color-series-7)",
  summary: "var(--color-series-4)",
  messages: "var(--color-text-secondary)"
}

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

function Ring({ ratio, percent, warn }: { ratio: number; percent: number | undefined; warn: boolean }) {
  const r = 11
  const c = 2 * Math.PI * r
  return (
    <span className={`chat-context-ring${warn ? " is-warn" : ""}`} aria-hidden>
      <svg width="26" height="26" viewBox="0 0 26 26">
        <circle cx="13" cy="13" r={r} fill="none" stroke="var(--color-control-active)" strokeWidth="2" />
        <circle cx="13" cy="13" r={r} fill="none" stroke={warn ? "var(--color-warning)" : "var(--color-text-muted)"} strokeWidth="2" strokeLinecap="round" strokeDasharray={`${c * ratio} ${c}`} transform="rotate(-90 13 13)" />
      </svg>
      {percent !== undefined ? <b>{percent}</b> : null}
    </span>
  )
}

export function ContextMeter({ usage, reload, onCompact, onNewChat }: { usage: ContextUsage | undefined; reload: () => void; onCompact: () => void; onNewChat: () => void }) {
  const ratio = usage ? ratioOf(usage) : undefined
  const label = !usage ? t("context.title") : ratio !== undefined ? t("context.used", { percent: formatPercent(ratio) }) : t("context.tokensOnly", { tokens: formatCompact(usage.usedTokens) })
  const name = label === t("context.title") ? label : `${t("context.title")} · ${label}`
  return (
    <DialogTrigger onOpenChange={(open) => open && reload()}>
      <AriaButton className="chat-context-trigger" aria-label={name}>
        <Ring ratio={ratio ?? 0} percent={usage ? percentOf(usage) : undefined} warn={(ratio ?? 0) >= ALERT} />
      </AriaButton>
      <Popover className="zr-popover chat-context-pop" placement="top end">
        <Dialog className="chat-context" aria-label={t("context.title")}>
          {({ close }) => (usage ? <Details usage={usage} onCompact={() => (close(), onCompact())} onNewChat={() => (close(), onNewChat())} /> : <p className="chat-tone-muted">{t("context.reading")}</p>)}
        </Dialog>
      </Popover>
    </DialogTrigger>
  )
}

function Details({ usage, onCompact, onNewChat }: { usage: ContextUsage; onCompact: () => void; onNewChat: () => void }) {
  const ratio = ratioOf(usage)
  const total = Math.max(1, usage.windowTokens ?? usage.usedTokens)
  const parts = usage.parts.filter((p) => p.tokens > 0)
  const free = usage.windowTokens === null ? undefined : Math.max(0, usage.windowTokens - usage.usedTokens)
  return (
    <>
      <div className="chat-context-head">
        <strong>{t("context.title")}</strong>
        {ratio !== undefined ? <span className={ratio >= ALERT ? "chat-tone-warning" : "chat-tone-muted"}>{t("context.used", { percent: formatPercent(ratio) })}</span> : null}
      </div>
      <div className="chat-context-bar" aria-hidden>
        {parts.map((p) => <span key={p.id} style={{ width: `${(p.tokens / total) * 100}%`, background: PART_COLOR[p.id] }} />)}
      </div>
      <p className="chat-tone-muted">{usage.windowTokens === null ? t("context.windowUnknown", { used: formatCompact(usage.usedTokens) }) : t("context.ofWindow", { used: formatCompact(usage.usedTokens), window: formatCompact(usage.windowTokens) })}</p>
      <ul className="chat-context-parts">
        {parts.map((p) => (
          <li key={p.id}><i style={{ background: PART_COLOR[p.id] }} aria-hidden /><span>{t(`context.parts.${p.id}` as MessageKey)}</span><span className="chat-tabular">{formatCompact(p.tokens)}</span></li>
        ))}
        {free !== undefined ? <li><i aria-hidden /><span>{t("context.free")}</span><span className="chat-tabular">{formatCompact(free)}</span></li> : null}
      </ul>
      {usage.lastInputTokens !== null ? <p className="chat-tone-secondary">{t("context.lastRead", { tokens: formatCompact(usage.lastInputTokens) })}</p> : null}
      <p className="chat-tone-muted">{`${t("context.autoCompact", { after: usage.compactAfter, now: usage.messagesSinceSummary })} ${t("context.estimate")}`}</p>
      <div className="chat-context-actions">
        <button type="button" onClick={onCompact}><Minimize2 size={14} strokeWidth={1.6} aria-hidden />{t("context.compactNow")}</button>
        <button type="button" onClick={onNewChat}><SquarePen size={14} strokeWidth={1.6} aria-hidden />{t("context.newChat")}</button>
      </div>
    </>
  )
}
