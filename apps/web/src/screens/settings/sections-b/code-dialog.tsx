// Invitation and device codes use the same dialog. Each copy action names what goes on the clipboard.
import { t } from "@zorel/i18n"
import { Button, Dialog, cx } from "@zorel/ui"
import { Copy } from "@zorel/icons"
import { useState } from "react"
import { MONO } from "../parts"
import { shell } from "./shell"
import { Actions, FieldBlock, Muted } from "./ui"

export interface Shown {
  origin: string
  code: string
  link: string | null | undefined
  web?: string | null | undefined
  hint: string
}

export function CodeDialog({ shown, onClose }: { shown: Shown; onClose: () => void }) {
  const [copied, setCopied] = useState<boolean>()
  const copy = async (value: string) => {
    try {
      await shell.copy(value)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Dialog title={t("people.codeTitle")} isOpen onClose={onClose} size="sm">
      <Muted className="block">{shown.hint}</Muted>
      <FieldBlock>
        <Muted>{t("servers.addressLabel")}</Muted>
        <span className={MONO}>{shown.origin}</span>
      </FieldBlock>
      <FieldBlock>
        <Muted>{t("servers.codeLabel")}</Muted>
        <span className={cx(MONO, "text-title")}>{shown.code}</span>
      </FieldBlock>
      <Actions className="justify-end">
        <Button variant="ghost" onPress={() => void copy(shown.code)} data-testid="code-copy">{t("people.copyCode")}</Button>
        {shown.link && (
          <Button variant={shown.web ? "ghost" : "secondary"} onPress={() => void copy(shown.link!)} data-testid="code-copy-invite">
            {t(shown.web ? "people.copyAppInvite" : "people.copyInvite")}
          </Button>
        )}
        {shown.web && (
          <Button onPress={() => void copy(shown.web!)} data-testid="code-copy-web">
            <Copy size={16} aria-hidden />
            {t("people.copyBrowserInvite")}
          </Button>
        )}
        <Button variant="primary" autoFocus onPress={onClose} data-testid="code-done">{t("common.close")}</Button>
      </Actions>
      <span role="status" className="text-small text-fg-muted empty:sr-only">
        {copied === undefined ? "" : t(copied ? "common.copied" : "people.copyFailed")}
      </span>
    </Dialog>
  )
}
