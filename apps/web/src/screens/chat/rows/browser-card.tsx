// The page an agent opened in a turn, beside the cards of what the reply made: its title and site, and a picture of it from
// edge to edge. It opens that agent's browser to watch; Take over opens it in the person's control.
// The picture is the browser as it is now, so only the newest reply that used it shows one: it moves while the agent works
// and stays as last seen once the page closes.
import { browserUse } from "@zorel/client"
import { t } from "@zorel/i18n"
import { cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { BARE } from "./parts"
import { Globe } from "@zorel/icons"
import { TakeOver } from "../../browser/take-over"
import { platform } from "../../../platform"
import { useChatCtx } from "../chat-context"
import { m } from "../messages"
import { agentName } from "../model/labels"

const PICTURE_MS = 4_000

/** The server's name for an agent's browser profile (browser.ts profileOf). */
export function ownerOf(agentId: string | null | undefined): string {
  const id = (agentId ?? "assistant").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64)
  return id || "assistant"
}

/** The last picture seen of each browser, by its route: one per agent and chat. */
const seen = new Map<string, string>()

/** The browser's page now: read once, and again every few seconds while `live`; undefined when it has none to show. */
function usePicture(path: string | undefined, live: boolean): string | undefined {
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!path) return
    let on = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      // No page, or one hidden while a password is typed, answers with no bytes: the last one seen stays.
      const raw = document.hidden ? undefined : await platform.call<ArrayBuffer | number[]>("engine_download", { path }).catch(() => undefined)
      const bytes = new Uint8Array(raw ?? [])
      if (bytes.length > 0) {
        const old = seen.get(path)
        seen.set(path, URL.createObjectURL(new Blob([bytes], { type: "image/jpeg" })))
        if (old) URL.revokeObjectURL(old)
        if (on) redraw((n) => n + 1)
      }
      if (on && live) timer = setTimeout(read, PICTURE_MS)
    }
    void read()
    return () => {
      on = false
      clearTimeout(timer)
    }
  }, [path, live])
  return path && seen.get(path)
}

export function BrowserCard({ agentId, steps, messageId }: { agentId: string | null; steps: Parameters<typeof browserUse>[0]; /** The saved reply it is in; none: the reply being written. */ messageId?: string }) {
  const ctx = useChatCtx()
  const used = browserUse(steps)
  const owner = ownerOf(agentId)
  const live = messageId === undefined
  const newest = live || (!!used && ctx.chat.messages.findLast((x) => x.agentId === agentId && browserUse(x.steps))?.id === messageId)
  const picture = usePicture(used && newest ? `/api/browser/picture?chat=${encodeURIComponent(ctx.chatId)}&owner=${encodeURIComponent(owner)}` : undefined, live)
  if (!used || (live && !used.host && !picture)) return null // still opening its first page
  const browser = t("browser.card.title", { name: agentName(ctx.agents, agentId) })
  const title = used.title ?? used.host ?? browser
  return (
    <section className={cx(picture ? "h-full" : "self-start", "relative flex min-w-0 flex-col overflow-hidden rounded-card border border-border bg-surface transition-colors duration-(--dur-fast) hover:bg-hover")} aria-label={`${browser}: ${title}`}>
      <div className="flex min-h-13 flex-none items-center gap-2.5 px-3.5 py-2">
        <Globe size={16} className="flex-none text-fg-muted" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-body-sm leading-5 font-medium text-fg" title={title}>{title}</span>
          {used.title && used.host && <span className="truncate text-small leading-small text-fg-muted">{used.host}</span>}
        </span>
      </div>
      {picture && (
        <div className="relative aspect-16/10 w-full flex-auto border-t border-border">
          <img src={picture} alt={t("browser.card.picture")} className="absolute inset-0 size-full object-cover object-left-top" />
        </div>
      )}
      {/* The whole card opens the browser to watch; Take over is above it. */}
      <button type="button" className={cx(BARE, "absolute inset-0")} aria-label={`${t("common.open")}: ${title}`} onClick={() => ctx.actions.openBrowser(owner, false)} />
      {picture && <TakeOver label={m("takeOver")} onPress={() => ctx.actions.openBrowser(owner, true)} />}
    </section>
  )
}
