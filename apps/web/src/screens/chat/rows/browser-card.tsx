// The browser card in a reply: when an agent opened a page in a turn, the reply shows a small picture of that page, whose
// browser it was, its last action and the address it ended on; the picture and Take over open that browser in the panel.
// The picture is the browser as it is now, so only the newest reply that used it shows one: it moves while the agent works
// and stays as last seen once the page closes.
import { browserUse } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { Button, cx } from "@zorel/ui"
import { useEffect, useState } from "react"
import { BARE, FRAME_LINE } from "./parts"
import { Globe, Cursor } from "@zorel/icons"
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
  if (!used) return null
  const title = t("browser.card.title", { name: agentName(ctx.agents, agentId) })
  const open = () => ctx.actions.openBrowser(owner)
  return (
    <section className={cx(FRAME_LINE, picture && "gap-4 py-3 pr-3 pl-3 phone:pl-3")} aria-label={title}>
      {picture ? (
        <button type="button" className={cx(BARE, "aspect-8/5 w-40 flex-none overflow-hidden rounded-control border border-border bg-field phone:w-24")} aria-label={title} onClick={open}>
          <img src={picture} alt={t("browser.card.picture")} className="size-full object-cover object-top" />
        </button>
      ) : (
        <Globe size={16} className="flex-none text-fg-muted phone:hidden" aria-hidden />
      )}
      <span className={cx("flex min-w-0 flex-1", picture ? "flex-col gap-1" : "items-baseline gap-2")}>
        <span className="truncate font-medium text-fg">{title}</span>
        <span className="truncate text-fg-muted">{[t(`browser.card.did.${used.did}` as MessageKey), used.host].filter(Boolean).join(" · ")}</span>
      </span>
      <Button variant="ghost" size="sm" className="flex-none text-fg touch:h-11 phone:px-2" onPress={open}>
        <Cursor size={16} aria-hidden />
        <span className={cx(picture && "phone:sr-only")}>{t("browser.card.takeOver")}</span>
      </Button>
    </section>
  )
}
