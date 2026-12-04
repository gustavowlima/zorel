// Permissions: what the app asks of this computer, each with what it unlocks and its own move. HACK: the webview has no native
// folder picker or system-settings opener yet (they come with the shell's plugins), so the work folder is typed and
// Accessibility opens by link; both stay in place for the shell to swap.
import { BrandMark } from "../../shell/brand-mark"
import { t } from "@zorel/i18n"
import { Button, Switch } from "@zorel/ui"
import { Bell, Eye, FolderOpen, Zap } from "lucide-react"
import { Head } from "./hello-step"
import { CardRows, OkBadge, Row, Tile } from "./rows"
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

export const isMac = (): boolean => /mac/i.test(globalThis.navigator?.platform ?? "")

export function PermsStep({ perms, onPerms, agentName, home, onAllowNotices, onOpenAccessibility }: { perms: Perms; onPerms: (p: Perms) => void; agentName: string; home?: string; onAllowNotices: () => void; onOpenAccessibility: () => void }) {
  const mac = isMac()
  const name = agentName === "" ? t("firstRun.defaultName") : agentName
  const loginKey = mac ? "loginMac" : "loginOther"
  const folder = perms.folder.trim()
  return (
    <>
      <div className="zr-onb-hero">
        <div className="zr-onb-mock" aria-hidden>
          <div className="zr-onb-mock-bar"><b>{t("firstRun.brand")}</b><span>14:32</span></div>
          <div className="zr-onb-mock-notice">
            <span className="zr-onb-mock-icon"><BrandMark className="zr-onb-mock-mark" /></span>
            <span>
              <b>{t("firstRun.permMockTitle", { name })}</b>
              <span className="zr-onb-muted zr-onb-block">{t("firstRun.permMockBody")}</span>
              <span className="zr-onb-mock-chips"><i>{t("firstRun.permMockDeny")}</i><i className="zr-onb-mock-primary">{t("firstRun.permMockApprove")}</i></span>
            </span>
          </div>
        </div>
      </div>
      <Head title={mac ? t("firstRun.permTitleMac") : t("firstRun.permTitleOther")} lede={t("firstRun.permLede")} />
      <div className="zr-onb-body">
        <CardRows>
          <Row
            tile={<Tile color="var(--color-danger)"><Bell size={17} /></Tile>}
            title={t("firstRun.perms.notifications.title")}
            hint={t("firstRun.perms.notifications.hint")}
            control={perms.notifications ? <OkBadge label={t("firstRun.permAllowed")} /> : <Button variant="secondary" size="sm" onPress={onAllowNotices}>{t("firstRun.permAllow")}</Button>}
          />
          <Row
            tile={<Tile color="var(--color-accent)"><FolderOpen size={17} /></Tile>}
            title={t("firstRun.perms.folder.title")}
            hint={folder === "" ? t("firstRun.perms.folder.none", { name }) : t("firstRun.perms.folder.hint", { folder: tilde(folder, home), name })}
            control={<input className="zr-input zr-onb-folder" data-size="sm" aria-label={t("firstRun.perms.folder.title")} placeholder={t("workspace.folderPlaceholder")} value={perms.folder} onChange={(e) => onPerms({ ...perms, folder: e.target.value })} />}
          />
          {mac && (
            <Row
              tile={<Tile color="var(--color-agent-1)"><Eye size={17} /></Tile>}
              title={t("firstRun.perms.accessibility.title")}
              optional
              hint={t("firstRun.perms.accessibility.hint")}
              control={<Button variant="secondary" size="sm" onPress={onOpenAccessibility}>{t("firstRun.permOpenSettings")}</Button>}
            />
          )}
          <Row
            tile={<Tile color="var(--color-success)"><Zap size={17} /></Tile>}
            title={t(`firstRun.perms.${loginKey}.title`)}
            hint={t(`firstRun.perms.${loginKey}.hint`)}
            control={<Switch isSelected={perms.login} onChange={(login) => onPerms({ ...perms, login })} aria-label={t(`firstRun.perms.${loginKey}.title`)}>{""}</Switch>}
          />
        </CardRows>
      </div>
    </>
  )
}
