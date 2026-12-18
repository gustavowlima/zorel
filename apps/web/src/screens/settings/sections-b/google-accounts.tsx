// Settings › Connectors › Your accounts: the person's own accounts that are not connectors (Google Calendar) and the
// Google OAuth client they sign in with. The sign-in and the client's dialog are the Agenda's.
import { t } from "@zorel/i18n"
import { Button, SettingsGroup, SettingRow } from "@zorel/ui"
import { Calendar } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { GoogleClientDialog, useGoogleConnect } from "../../agenda/google"
import type { GoogleClientInfo } from "./types"
import { ErrorLine } from "./ui"

/** Your accounts: Google Calendar's Connect or Disconnect, and the Google client. */
export function YourAccounts({ onError }: { onError: (text: string) => void }): ReactNode {
  const google = useResource(engine.settingsB.google)
  const [client, setClient] = useState<GoogleClientInfo | null>(null)
  const reload = google.reload
  const sign = useGoogleConnect(reload)
  const waiting = sign.state.kind === "waiting"
  const account = google.state.kind === "ready" ? google.state.data : undefined
  const failed = () => onError(t("connectors.failed"))
  const label = account?.connected && account.email ? `${t("agenda.google")} · ${account.email}` : t("agenda.google")
  return (
    <SettingsGroup title={t("connectors.yourAccounts")}>
      <SettingRow
        lead={<Calendar size={20} aria-hidden />}
        title={label}
        control={
          <>
            <Button variant="ghost" size="sm" onPress={() => void engine.settingsB.googleClient().then(setClient, failed)} data-testid="google-client">{t("google.client")}</Button>
            {account?.connected ? (
              <Button size="sm" onPress={() => void engine.settingsB.googleDisconnect().then(reload, failed)} data-testid="google-disconnect">{t("connectors.disconnect")}</Button>
            ) : (
              <Button size="sm" isDisabled={waiting} onPress={() => void sign.start()} data-testid="google-connect">{waiting ? t("connectors.waiting") : t("connectors.connect")}</Button>
            )}
          </>
        }
      />
      {sign.notice && <p className="m-0 text-small text-fg-muted" role="note">{sign.notice}</p>}
      {sign.state.kind === "failed" && <ErrorLine>{sign.state.message}</ErrorLine>}
      {client && <GoogleClientDialog info={client} onClose={() => setClient(null)} onSaved={() => (setClient(null), reload())} />}
      {sign.dialog}
    </SettingsGroup>
  )
}
