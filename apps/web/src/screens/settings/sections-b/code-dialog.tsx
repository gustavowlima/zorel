// What to hand over so that someone (or another device) gets in: the links first, then the code and the address to type.
// One line each, with its own Copy. Team invites and device codes use the same dialog.
import { t } from "@zorel/i18n"
import { cx, Dialog, DialogBody, SettingsCard } from "@zorel/ui"
import { useState } from "react"
import { CopyButton, MONO } from "../parts"
import { m } from "./team-messages"
import { ErrorLine, Muted } from "./ui"

export interface Shown {
  title?: string
  origin: string
  code: string
  link: string | null | undefined
  web?: string | null | undefined
  hint: string
}

export function CodeDialog({ shown, onClose }: { shown: Shown; onClose: () => void }) {
  const [failed, setFailed] = useState(false)
  const lines = [
    { id: "web", label: m("linkBrowser"), value: shown.web },
    { id: "invite", label: m(shown.web ? "linkApp" : "link"), value: shown.link },
    { id: "code", label: t("servers.codeLabel"), value: shown.code },
    { id: "address", label: t("servers.addressLabel"), value: shown.origin }
  ].filter((line) => line.value)
  return (
    <Dialog title={shown.title ?? t("people.codeTitle")} isOpen onClose={onClose} closeLabel={t("common.close")}>
      <DialogBody>{shown.hint}</DialogBody>
      <SettingsCard>
        {lines.map(({ id, label, value }, i) => (
          <div key={id} className="flex items-center gap-4 py-3">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <Muted>{label}</Muted>
              <span className={cx(MONO, "truncate select-all", id === "code" ? "text-title leading-title font-semibold" : "text-small leading-small")}>{value}</span>
            </div>
            <CopyButton text={value!} label={t("common.copy")} aria-label={`${t("common.copy")}: ${label}`} variant={i === 0 ? "primary" : "ghost"} onFailed={() => setFailed(true)} data-testid={`code-copy-${id}`} />
          </div>
        ))}
      </SettingsCard>
      {failed && <ErrorLine className="text-small">{t("people.copyFailed")}</ErrorLine>}
    </Dialog>
  )
}
