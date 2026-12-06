// A Save page card: an agent offers a knowledge page (the server's `zorel_knowledge_write` approval; args = "# title\n\nbody").
// It sits under the reply, quiet: the page's title and its first words, then Ignore / Save page.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { FileText } from "lucide-react"
import type { Approval } from "../../../shell/types"

export const PAGE_TOOL = "zorel_knowledge_write"
export const isPage = (a: Approval) => a.tool === PAGE_TOOL

/** The title and the body's opening words, from the card's "# title\n\nbody". */
export function pageOf(args: string): { title: string; lead: string } {
  const [head = "", ...rest] = args.split("\n")
  const lead = rest.join(" ").replace(/[#*_`>-]+/g, " ").replace(/\s+/g, " ").trim()
  return { title: head.replace(/^#\s*/, "").trim(), lead: lead.length > 140 ? `${lead.slice(0, 140)}…` : lead }
}

export function PageCard({ approval, onSave, onIgnore }: { approval: Approval; onSave: () => void; onIgnore: () => void }) {
  const { title, lead } = pageOf(approval.args)
  return (
    <section className="chat-page" aria-label={t("chat.page.suggest", { title })}>
      <div className="chat-page-head">
        <span className="chat-page-mark" aria-hidden><FileText size={16} strokeWidth={1.6} /></span>
        <div className="chat-page-text">
          <span className="chat-page-kind">{t("chat.page.kind")}</span>
          <strong>{title}</strong>
          {lead ? <p>{lead}</p> : null}
        </div>
      </div>
      <div className="chat-page-actions">
        <Button variant="ghost" size="sm" onPress={onIgnore}>{t("chat.connect.ignore")}</Button>
        <Button variant="secondary" size="sm" onPress={onSave}>{t("chat.page.save")}</Button>
      </div>
    </section>
  )
}
