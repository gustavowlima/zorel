// The browser card in a reply (browser-card.rs): when an agent used its browser in a turn, the reply shows whose browser it
// was, its last action and the address it ended on; Take over opens that browser in the panel.
// HACK: the live picture (GET /api/browser/picture, bytes every 4 s) is left out: the page's engine transport carries JSON
// only. It comes with the browser panel's own binary call.
import { browserUse } from "@zorel/client"
import { t, type MessageKey } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { RowCard } from "./parts"
import { Globe, Cursor } from "@zorel/icons"
import { useChatCtx } from "../chat-context"
import { agentName } from "../model/labels"
import type { Message } from "../types"

/** The server's name for an agent's browser profile (browser.ts profileOf). */
export function ownerOf(agentId: string | null | undefined): string {
  const id = (agentId ?? "assistant").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 64)
  return id || "assistant"
}

export function BrowserCard({ message }: { message: Message }) {
  const ctx = useChatCtx()
  const used = browserUse(message.steps)
  if (!used) return null
  const owner = ownerOf(message.agentId)
  const name = agentName(ctx.agents, message.agentId)
  const did = t(`browser.card.did.${used.did}` as MessageKey).toLowerCase()
  return (
    <RowCard as="section" surface className="max-w-120 overflow-hidden" aria-label={t("browser.card.title", { name })}>
      <header className="flex items-center gap-2 border-b border-border px-3 py-1.5">
        <Globe size={16} className="text-fg-muted" aria-hidden />
        <span className="min-w-0 flex-1 truncate"><strong className="font-medium">{t("browser.card.title", { name })}</strong> <span className="text-fg-muted">· {did}</span></span>
        <Button variant="ghost" size="sm" onPress={() => ctx.actions.openBrowser(owner)}>
          <Cursor size={16} aria-hidden />
          {t("browser.card.takeOver")}
        </Button>
      </header>
      {used.host ? (
        <div className="m-3 flex h-(--control-h-sm) items-center gap-2 rounded-full bg-control px-3 text-fg-muted">
          <Globe size={16} aria-hidden />
          {used.host}
        </div>
      ) : null}
    </RowCard>
  )
}
