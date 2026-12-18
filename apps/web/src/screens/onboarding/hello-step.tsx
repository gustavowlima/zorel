// Hello: what to call the person; or an invite to a team.
import { t } from "@zorel/i18n"
import { Button, Collapse } from "@zorel/ui"
import { useState } from "react"
import { platform } from "../../platform"
import { FIELD, Head } from "./chrome"
import { m } from "./messages"

export function HelloStep({ name, onName, onUseInvite }: { name: string; onName: (v: string) => void; onUseInvite: (invite: string) => void }) {
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invite, setInvite] = useState("")
  const takeInvite = () => invite.trim() !== "" && onUseInvite(invite.trim())
  return (
    <>
      <Head title={t("firstRun.helloTitle")} lede={m("helloLede")} />
      {/* biome-ignore lint/a11y/noAutofocus: the step has one field; focusing it on arrival is the point of the screen. */}
      <input className={FIELD} aria-label={t("firstRun.namePlaceholder")} placeholder={t("firstRun.namePlaceholder")} autoComplete="given-name" value={name} onChange={(e) => onName(e.target.value)} autoFocus />
      {/* A browser is already in its server: only the app joins another. */}
      {platform.supports("places") && (
        <div className="text-center">
          <Button variant="link" className="px-0!" aria-expanded={inviteOpen} onPress={() => setInviteOpen((open) => !open)}>{t("firstRun.haveInvite")}</Button>
          <Collapse open={inviteOpen}>
            <div className="flex gap-2 pt-3">
              <input className="zr-input min-w-0 flex-1" aria-label={t("firstRun.inviteName")} placeholder={t("firstRun.invitePlaceholder")} value={invite} onChange={(e) => setInvite(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); takeInvite() } }} />
              <Button isDisabled={invite.trim() === ""} onPress={takeInvite}>{t("firstRun.continue")}</Button>
            </div>
          </Collapse>
        </div>
      )}
    </>
  )
}
