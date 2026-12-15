// A code shown once, with the server's address: invites (Team) and "connect another computer" (Devices) both end here.
import { t } from "@zorel/i18n"
import { Button, Dialog, cx } from "@zorel/ui"
import { Copy } from "@zorel/icons"
import { MONO } from "../parts.tsx"
import { shell } from "./shell"
import { Actions, FieldBlock, Muted } from "./ui"

export interface Shown {
  origin: string
  code: string
  link: string | null | undefined
  web?: string | null | undefined
  hint: string
}

/** Shows a code once, with the server's address: "Copy invite" copies the invite link (the one thing the other computer pastes), and the code stays on screen to be read aloud or typed by hand. */
export function CodeDialog({ shown, onClose }: { shown: Shown; onClose: () => void }) {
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
        <Button variant="ghost" onPress={() => void shell.copy(shown.code)} data-testid="code-copy">{t("people.copyCode")}</Button>
        {shown.link && (
          <Button onPress={() => void shell.copy(shown.link!)} data-testid="code-copy-invite">
            <Copy size={16} aria-hidden />
            {t("people.copyInvite")}
          </Button>
        )}
        {shown.web && (
          <Button variant="ghost" onPress={() => void shell.copy(shown.web!)} data-testid="code-copy-web">
            <Copy size={16} aria-hidden />
            {t("people.copyWebInvite")}
          </Button>
        )}
        <Button variant="primary" autoFocus onPress={onClose} data-testid="code-done">{t("common.close")}</Button>
      </Actions>
    </Dialog>
  )
}
