// Hello: the mark; who are you; or an invite to a team.
import { t } from "@zorel/i18n"
import { Button, cx } from "@zorel/ui"
import { useState } from "react"
import { platform } from "../../platform"
import { BrandMark } from "../../shell/brand-mark"
import { Hero, ONB_FIELD } from "./rows"

/** The two rings that go out from the mark. */
const RIPPLE = "zr-onb-rip absolute inset-0 rounded-full border border-border-strong opacity-0"

export function HelloStep({ name, onName, invite, onInvite, onUseInvite, onEnter }: { name: string; onName: (v: string) => void; invite: string; onInvite: (v: string) => void; onUseInvite: () => void; onEnter: () => void }) {
  const [inviteOpen, setInviteOpen] = useState(false)
  return (
    <>
      <Hero><span className="relative inline-flex size-21 text-fg" aria-hidden><i className={RIPPLE} /><i className={RIPPLE} style={{ animationDelay: "2s" }} /><BrandMark className="size-21" /></span></Hero>
      <Head title={t("firstRun.helloTitle")} lede={t("firstRun.helloLede")} />
      <div className="mt-9 flex w-full max-w-130 flex-col items-center gap-3">
        {/* biome-ignore lint/a11y/noAutofocus: the first step of onboarding has one field; focusing it on arrival is the point of the screen. */}
        <input className={cx(ONB_FIELD, "text-center")} aria-label={t("firstRun.namePlaceholder")} placeholder={t("firstRun.namePlaceholder")} value={name} onChange={(e) => onName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onEnter() } }} autoFocus />
        {/* A browser is already in its server: only the app joins another. */}
        {platform.supports("places") && <Button variant="ghost" size="sm" className="h-(--control-h-xs) px-2.5" aria-expanded={inviteOpen} onPress={() => setInviteOpen((open) => !open)}>{t("firstRun.haveInvite")}</Button>}
        {inviteOpen && (
          <input className="zr-input w-full" aria-label={t("firstRun.inviteName")} placeholder={t("firstRun.invitePlaceholder")} value={invite} onChange={(e) => onInvite(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onUseInvite() } }} />
        )}
      </div>
    </>
  )
}

/** The step's headline and the line under it. */
export function Head({ title, lede }: { title: string; lede: string }) {
  return (
    <div className="mt-5 w-full max-w-160 text-center">
      <h1 className="m-0 text-headline leading-headline font-bold tracking-tight">{title}</h1>
      <p className="mt-2 mb-0 text-lead leading-lead text-fg-muted">{lede}</p>
    </div>
  )
}
