// An agent asks for a login to a site (the server's `zorel_vault_request` approval; summary = the site): Not now, or the
// dialog that saves it. Answering yes comes after the save, so the agent never hears "saved" about nothing.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import type { Approval } from "../../shell/types"
import { LoginDialog, type VaultItem } from "./login-dialog"

export const siteName = (approval: Approval) => URL.parse(approval.summary)?.host ?? approval.summary

/** The two answers, and the dialog. A login already saved for that site opens to add the agent to it. */
export function LoginRequestActions({ approval: a, focus, onDecide }: { approval: Approval; /** The card in focus carries the solid button. */ focus: boolean; onDecide: (outcome: "approved" | "denied") => void }) {
  const [open, setOpen] = useState<{ item?: VaultItem | undefined } | null>(null)
  const start = () =>
    void engine.vault.list().then(
      (items) => setOpen({ item: items.find((i) => i.origin === a.summary) }),
      () => setOpen({})
    )
  return (
    <>
      <Button size="sm" onPress={() => onDecide("denied")}>{t("vault.askNotNow")}</Button>
      <Button variant={focus ? "primary" : "secondary"} size="sm" onPress={start}>{t("vault.askSave")}</Button>
      {open && <LoginDialog item={open.item} site={a.summary} addAgent={a.agentId ?? undefined} onClose={() => setOpen(null)} onSaved={() => onDecide("approved")} />}
    </>
  )
}
