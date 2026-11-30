// Hello: the mark; who are you; or an invite to a team.
import { t } from "@zorel/i18n"
import { Button } from "@zorel/ui"
import { useState } from "react"
import { BrandMark } from "../../shell/brand-mark"

export function HelloStep({ name, onName, invite, onInvite, onUseInvite, onEnter }: { name: string; onName: (v: string) => void; invite: string; onInvite: (v: string) => void; onUseInvite: () => void; onEnter: () => void }) {
  const [inviteOpen, setInviteOpen] = useState(false)
  return (
    <>
      <div className="zr-onb-hero"><span className="zr-onb-mark" aria-hidden><i /><i /><BrandMark className="zr-onb-mark-svg" /></span></div>
      <Head title={t("firstRun.helloTitle")} lede={t("firstRun.helloLede")} />
      <div className="zr-onb-body zr-onb-center">
        <input className="zr-onb-field zr-onb-field-center" aria-label={t("firstRun.namePlaceholder")} placeholder={t("firstRun.namePlaceholder")} value={name} onChange={(e) => onName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter() } }} autoFocus />
        <Button variant="ghost" size="sm" className="zr-onb-invite-toggle" aria-expanded={inviteOpen} onPress={() => setInviteOpen((open) => !open)}>{t("firstRun.haveInvite")}</Button>
        {inviteOpen && (
          <input className="zr-input zr-onb-invite" aria-label={t("firstRun.inviteName")} placeholder={t("firstRun.invitePlaceholder")} value={invite} onChange={(e) => onInvite(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onUseInvite() } }} />
        )}
      </div>
    </>
  )
}

/** The step's headline and the line under it. */
export function Head({ title, lede }: { title: string; lede: string }) {
  return (
    <div className="zr-onb-head">
      <h1 className="zr-onb-title">{title}</h1>
      <p className="zr-onb-lede">{lede}</p>
    </div>
  )
}
