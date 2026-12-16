// Permissions: what the app asks of this computer, each with what it unlocks and its own move. HACK: the webview has no native
// folder picker or system-settings opener yet (they come with the shell's plugins), so the work folder is typed and
// Accessibility opens by link; both stay in place for the shell to swap.
import { platform } from "../../platform"
import { BrandMark } from "../../shell/brand-mark"
import { IS_MAC } from "../../shell/platform"
import { t } from "@zorel/i18n"
import { Button, Switch } from "@zorel/ui"
import { Bell, Eye, FolderOpen, Bolt } from "@zorel/icons"
import { Head } from "./hello-step"
import { BODY, CardRows, Hero, MOCK, MockChip, OkBadge, Row, Tile } from "./rows"
import { tilde } from "./rules"

/** What the person allowed here (applied when the first run finishes, except the notice, which is sent when it is allowed). "Do it later" is the default: nothing. */
export interface Perms {
  notifications: boolean
  /** Open when the computer starts. */
  login: boolean
  /** The work folder the first agent's project is made on. */
  folder: string
}

export const NO_PERMS: Perms = { notifications: false, login: false, folder: "" }
export const ACCESSIBILITY_PAGE = "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"

export function PermsStep({ perms, onPerms, agentName, home, onAllowNotices, onOpenAccessibility }: { perms: Perms; onPerms: (p: Perms) => void; agentName: string; home?: string; onAllowNotices: () => void; onOpenAccessibility: () => void }) {
  // A browser may be on another computer than Zorel: what opens or reaches that computer is asked only in the app.
  const app = platform.supports("openAtLogin")
  const mac = IS_MAC && app
  const name = agentName === "" ? t("firstRun.defaultName") : agentName
  const loginKey = mac ? "loginMac" : "loginOther"
  const folder = perms.folder.trim()
  return (
    <>
      <Hero>
        <div className={MOCK} aria-hidden>
          <div className="flex justify-between border-b border-border px-3 py-1 text-fg-secondary"><b>{t("firstRun.brand")}</b><span>14:32</span></div>
          <div className="absolute top-7 right-2.5 flex w-59 gap-2 rounded-menu border border-border bg-raised p-2.5">
            <span className="inline-flex size-6.5 flex-none items-center justify-center rounded-tag bg-fg font-semibold text-frame"><BrandMark className="size-4" /></span>
            <span>
              <b>{t("firstRun.permMockTitle", { name })}</b>
              <span className="block text-fg-muted">{t("firstRun.permMockBody")}</span>
              <span className="mt-1.5 flex gap-1"><MockChip>{t("firstRun.permMockDeny")}</MockChip><MockChip primary>{t("firstRun.permMockApprove")}</MockChip></span>
            </span>
          </div>
        </div>
      </Hero>
      <Head title={mac ? t("firstRun.permTitleMac") : t("firstRun.permTitleOther")} lede={t("firstRun.permLede")} />
      <div className={BODY}>
        <CardRows>
          <Row
            tile={<Tile color="var(--color-danger)"><Bell size={20} /></Tile>}
            title={t("firstRun.perms.notifications.title")}
            hint={t("firstRun.perms.notifications.hint")}
            control={perms.notifications ? <OkBadge label={t("firstRun.permAllowed")} /> : <Button variant="secondary" size="sm" onPress={onAllowNotices}>{t("firstRun.permAllow")}</Button>}
          />
          <Row
            tile={<Tile color="var(--color-accent)"><FolderOpen size={20} /></Tile>}
            title={t("firstRun.perms.folder.title")}
            hint={folder === "" ? t("firstRun.perms.folder.none", { name }) : t("firstRun.perms.folder.hint", { folder: tilde(folder, home), name })}
            control={<input className="zr-input w-37.5" data-size="sm" aria-label={t("firstRun.perms.folder.title")} placeholder={t("workspace.folderPlaceholder")} value={perms.folder} onChange={(e) => onPerms({ ...perms, folder: e.target.value })} />}
          />
          {mac && (
            <Row
              tile={<Tile color="var(--color-agent-1)"><Eye size={20} /></Tile>}
              title={t("firstRun.perms.accessibility.title")}
              optional
              hint={t("firstRun.perms.accessibility.hint")}
              control={<Button variant="secondary" size="sm" onPress={onOpenAccessibility}>{t("firstRun.permOpenSettings")}</Button>}
            />
          )}
          {app && <Row
            tile={<Tile color="var(--color-success)"><Bolt size={20} /></Tile>}
            title={t(`firstRun.perms.${loginKey}.title`)}
            hint={t(`firstRun.perms.${loginKey}.hint`)}
            control={<Switch isSelected={perms.login} onChange={(login) => onPerms({ ...perms, login })} aria-label={t(`firstRun.perms.${loginKey}.title`)}>{""}</Switch>}
          />}
        </CardRows>
      </div>
    </>
  )
}
