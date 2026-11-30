// Small pieces the agents screens share: a tag, a confirm dialog and the engine's words for a refusal. Local on purpose (extract to @zorel/ui at the second screen that needs one).
import { t } from "@zorel/i18n"
import { Button, Dialog } from "@zorel/ui"
import type { ReactNode } from "react"
import "./agents.css"

export function Tag({ children, hint }: { children: ReactNode; hint?: string }) {
  return <span className="ag-tag" title={hint}>{children}</span>
}

/** A destructive or irreversible step, confirmed once. */
export function Confirm({ title, body, action, isOpen, onClose, onConfirm }: { title: string; body: string; action: string; isOpen: boolean; onClose: () => void; onConfirm: () => void }) {
  return (
    <Dialog title={title} isOpen={isOpen} onClose={onClose}>
      <p className="ag-hint">{body}</p>
      <div className="ag-actions">
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="danger" onPress={() => { onClose(); onConfirm() }}>{action}</Button>
      </div>
    </Dialog>
  )
}

/** The engine's own words for a refusal, else the fallback. */
export function refusal(error: unknown, fallback: string): string {
  const body = (error as { body?: { message?: unknown } } | undefined)?.body
  return typeof body?.message === "string" && body.message !== "" ? body.message : fallback
}
