// An agent asks for a login to a site (the server's `zorel_vault_request` approval; summary = the site): Not now, or the
// dialog that saves it. Answering yes comes after the save, so the agent never hears "saved" about nothing.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import type { Approval } from "../../shell/types"
import { LogoTile } from "../logo-tile"
import { LoginDialog, type VaultItem } from "./login-dialog"

export const siteName = (approval: Approval) => URL.parse(approval.summary)?.host ?? approval.summary

/** The two answers, and the dialog. A login already saved for that site opens to add the agent to it. */
export function LoginRequestActions({ approval: a, size = "md", onDecide }: { approval: Approval; size?: "xs" | "sm" | "md"; onDecide: (outcome: "approved" | "denied") => void }) {
  const [open, setOpen] = useState<{ item?: VaultItem | undefined } | null>(null)
  const start = () =>
    void engine.vault.list().then(
      (items) => setOpen({ item: items.find((i) => i.origin === a.summary) }),
      () => setOpen({})
    )
  return (
    <>
      <Button variant="secondary" size={size} onPress={() => onDecide("denied")}>{t("vault.askNotNow")}</Button>
      <Button variant="primary" size={size} onPress={start}>{t("vault.askSave")}</Button>
      {open && <LoginDialog item={open.item} site={a.summary} addAgent={a.agentId ?? undefined} onClose={() => setOpen(null)} onSaved={() => onDecide("approved")} />}
    </>
  )
}

/** The card in the agent's reply. */
export function LoginRequestCard({ approval, onDecide }: { approval: Approval; onDecide: (outcome: "approved" | "denied") => void }) {
  const title = t("vault.askTitle", { host: siteName(approval) })
  return (
    <section className="flex w-full max-w-80 flex-col gap-3 self-start rounded-card bg-control p-3" aria-label={title}>
      <div className="flex items-center gap-3">
        <LogoTile kind="connectors" name={siteName(approval)} className="inline-flex size-10 flex-none items-center justify-center rounded-item bg-hover font-semibold text-fg-secondary" />
        <div className="flex min-w-0 flex-1 flex-col">
          <strong className="font-semibold wrap-anywhere text-fg">{title}</strong>
          <span className="text-small text-fg-muted">{t("vault.askSafe")}</span>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <LoginRequestActions approval={approval} onDecide={onDecide} />
      </div>
    </section>
  )
}
