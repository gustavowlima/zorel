// The page an agent opened in a turn, beside the cards of what the reply made: its title and site, and a picture of it from
// edge to edge. It opens that agent's browser in the panel, where the person can take over.
// The picture is the browser as it is now, so only the newest reply that used it shows one: it moves while the agent works
// and stays as last seen once the page closes.
import { browserUse } from "@zorel/client"
import { t } from "@zorel/i18n"
import { cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { BARE } from "./parts"
import { Globe, Maximize } from "@zorel/icons"
import { platform } from "../../../platform"
import { useChatCtx } from "../chat-context"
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
  const title = used.title ?? used.host ?? t("browser.card.title", { name: agentName(ctx.agents, agentId) })
  return (
    <button
      type="button"
      className={cx(BARE, picture ? "h-full" : "self-start", "group/page flex w-full flex-col min-w-0 overflow-hidden rounded-card border border-border bg-surface transition-colors duration-(--dur-fast) hover:bg-hover")}
      aria-label={`${t("browser.card.title", { name: agentName(ctx.agents, agentId) })}: ${title}`}
      onClick={() => ctx.actions.openBrowser(owner)}
    >
      <span className="flex h-10 w-full flex-none items-center gap-2.5 px-3.5 text-small leading-small">
        <Globe size={16} className="flex-none text-fg-muted" aria-hidden />
        <span className="min-w-0 flex-none truncate font-medium text-fg max-w-7/10" title={title}>{title}</span>
        {used.title && used.host && <span className="ml-auto min-w-0 truncate text-fg-muted">{used.host}</span>}
      </span>
      {picture && (
        <span className="relative block aspect-16/10 w-full flex-auto border-t border-border">
          <img src={picture} alt={t("browser.card.picture")} className="absolute inset-0 size-full object-cover object-left-top" />
          <span className="absolute inset-0 m-auto flex h-8 w-fit items-center gap-1.5 rounded-full bg-canvas px-3 text-small font-medium text-fg opacity-0 transition-opacity duration-(--dur-fast) group-hover/page:opacity-100 motion-reduce:transition-none" aria-hidden>
            <Maximize size={14} />
            {t("common.open")}
          </span>
        </span>
      )}
    </button>
  )
}
