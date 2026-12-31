// A phone's More page, one of its tabs (phone-tabs.tsx): the places without a tab of their own, usage, settings and the pause.
import { t } from "@zorel/i18n"
import { Page, SettingLink, SettingRow, SettingsCard, Switch } from "@zorel/ui"
import { Bell, Chart, Gear, Pause, type ZIcon } from "@zorel/icons"
import { Navigate, useNavigate } from "react-router"
import { paths, PLACES } from "./navigation"
import { mergePlaces } from "./order"
import { usePhone } from "./phone-nav"
import { moreLabel, TABS } from "./phone-tabs"
import { usePrefs } from "./prefs"
import { usePaused } from "./sidebar-foot"
import { useShell } from "./store"
import { TopBar } from "./top-bar"

export default function PhoneMore() {
  const { pending, desk } = useShell()
  const prefs = usePrefs()
  const pause = usePaused()
  const navigate = useNavigate()
  const phone = usePhone()
  if (!phone) return <Navigate to={paths.home()} replace />
  const link = (Icon: ZIcon, title: string, path: string, count = 0) => (
    <SettingLink key={path} lead={<Icon size={20} aria-hidden />} title={title} {...(count > 0 && { end: <span className="flex items-center gap-2 text-small text-fg-muted"><i className="size-2 rounded-full bg-warning" aria-hidden />{count}</span> })} onPress={() => navigate(path)} />
  )
  const places = mergePlaces(prefs.places, PLACES.map((p) => p.id)).flatMap((id) => PLACES.filter((p) => p.id === id && (!p.needs || desk.numbers.length > 0) && !p.tool && !TABS.includes(p.id)))
  return (
    <Page>
      <TopBar title={moreLabel()} />
      <SettingsCard>
        {link(Bell, t("nav.needsYou"), paths.inbox, pending)}
        {places.map((p) => link(p.icon, t(p.label), `/${p.path}`))}
      </SettingsCard>
      <SettingsCard>
        {link(Chart, t("nav.usage"), paths.usage)}
        {link(Gear, t("nav.settings"), paths.settings)}
        <SettingRow lead={<Pause size={20} aria-hidden />} title={t("pause.all")} control={<Switch aria-label={t("pause.all")} isSelected={pause.paused} onChange={pause.toggle}>{null}</Switch>} />
      </SettingsCard>
    </Page>
  )
}
