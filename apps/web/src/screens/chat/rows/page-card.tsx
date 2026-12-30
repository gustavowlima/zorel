// A Save page card: an agent offers a knowledge page (the server's `zorel_knowledge_write` approval; args = "# title\n\nbody").
// It sits under the reply, quiet: the page's title and its first words, then Ignore / Save page.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { cx } from "@zorel/ui"
import { WAIT_CARD } from "./parts"
import { DocumentIcon } from "@zorel/icons"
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
    <section className={cx("flex w-full max-w-90 flex-col gap-2 self-start p-4", WAIT_CARD)} aria-label={t("chat.page.suggest", { title })}>
      <div className="flex items-start gap-2.5">
        <span className="inline-flex size-7 flex-none items-center justify-center rounded-item bg-control text-fg-secondary" aria-hidden><DocumentIcon size={16} /></span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-small text-fg-muted">{t("chat.page.kind")}</span>
          <strong className="truncate font-medium text-fg">{title}</strong>
          {lead ? <p className="m-0 line-clamp-2 text-small text-fg-muted">{lead}</p> : null}
        </div>
      </div>
      <div className="flex justify-end gap-1.5">
        <Button size="sm" onPress={onIgnore}>{t("chat.connect.ignore")}</Button>
        <Button variant="secondary" size="sm" onPress={onSave}>{t("chat.page.save")}</Button>
      </div>
    </section>
  )
}
