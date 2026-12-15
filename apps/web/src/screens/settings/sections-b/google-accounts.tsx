// Settings › Connectors › Your accounts: the person's own accounts that are not connectors (Google Calendar) and the
// Google OAuth client they sign in with.
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, SettingsGroup, SettingRow } from "@zorel/ui"
import { Calendar } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { engine } from "../../../engine"
import { usePollUntil } from "../../../state/poll"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { MONO } from "../parts.tsx"
import { shell } from "./shell"
import { Actions, ErrorLine, FieldBlock, Muted } from "./ui"

/** Your accounts: the person's own accounts that are not connectors (Google Calendar): Connect or Disconnect, and the Google client. */
export function YourAccounts({ onError }: { onError: (text: string) => void }): ReactNode {
  const google = useResource(engine.settingsB.google)
  const [editing, setEditing] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const reload = google.reload
  // After the sign-in opens in the browser, look again until the account is there (2 s, up to 5 minutes).
  usePollUntil(waiting, reload, google.state.kind === "ready" && google.state.data.connected, () => setWaiting(false))
  const account = google.state.kind === "ready" ? google.state.data : undefined
  const connect = () =>
    engine.settingsB.googleConnect().then(
      ({ authorizeUrl }) => {
        void shell.openUrl(authorizeUrl)
        setWaiting(true)
      },
      (e: unknown) => {
        console.error("google", e)
        // No client yet: the person sets it up first.
        setEditing(true)
      }
    )
  const disconnect = () => void engine.settingsB.googleDisconnect().then(reload, () => onError(t("connectors.failed")))
  const label = account?.connected && account.email ? `${t("agenda.google")} · ${account.email}` : t("agenda.google")
  return (
    <SettingsGroup title={t("connectors.yourAccounts")}>
      <SettingRow
        lead={<Calendar size={20} aria-hidden />}
        title={label}
        control={
          <>
            <Button variant="ghost" size="sm" onPress={() => setEditing(true)} data-testid="google-client">{t("google.client")}</Button>
            {account?.connected ? (
              <Button size="sm" onPress={disconnect} data-testid="google-disconnect">{t("connectors.disconnect")}</Button>
            ) : (
              <Button size="sm" isDisabled={waiting} onPress={() => void connect()} data-testid="google-connect">{waiting ? t("connectors.waiting") : t("connectors.connect")}</Button>
            )}
          </>
        }
      />
      {editing && <GoogleClientDialog onClose={() => setEditing(false)} onSaved={reload} />}
    </SettingsGroup>
  )
}

/** The Google OAuth client the person sets, changes or removes (a team's applies to everyone). */
function GoogleClientDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const info = useResource(engine.settingsB.googleClient)
  return (
    <Dialog title={t("google.setupTitle")} isOpen onClose={onClose} size="md">
      <Loaded resource={info.state} reload={info.reload}>
        {(c) => <GoogleClientForm info={c} onClose={onClose} onSaved={() => (onSaved(), info.reload())} />}
      </Loaded>
    </Dialog>
  )
}

function GoogleClientForm({ info, onClose, onSaved }: { info: { configured: boolean; clientId: string | null; redirectUri: string; fromEnv: boolean; team: boolean; canEdit: boolean }; onClose: () => void; onSaved: () => void }) {
  const [clientId, setClientId] = useState(info.clientId ?? "")
  const [secret, setSecret] = useState("")
  const [error, setError] = useState<string | undefined>()
  const save = () =>
    engine.settingsB.setGoogleClient(clientId.trim(), secret.trim() === "" ? undefined : secret.trim()).then(
      () => (onSaved(), onClose()),
      () => setError(t("google.saveFailed"))
    )
  const clear = () => engine.settingsB.clearGoogleClient().then(() => (onSaved(), onClose()), () => setError(t("google.saveFailed")))
  if (!info.canEdit) return <Muted className="block">{t("google.askAdmin")}</Muted>
  return (
    <FieldBlock className="gap-3">
      <Muted className="block">{info.team ? t("google.setupLedeTeam") : t("google.setupLede")}</Muted>
      <Field autoFocus label={t("google.clientId")} value={clientId} onChange={setClientId} isDisabled={info.fromEnv} />
      <Field type="password" label={t("google.clientSecret")} value={secret} onChange={setSecret} isDisabled={info.fromEnv} />
      <FieldBlock>
        <Muted>{t("google.redirect")}</Muted>
        <span className={MONO}>{info.redirectUri}</span>
      </FieldBlock>
      {error && <ErrorLine>{error}</ErrorLine>}
      <Actions className="justify-end">
        {info.configured && !info.fromEnv && <Button variant="ghost" onPress={() => void clear()}>{t("common.remove")}</Button>}
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={info.fromEnv || clientId.trim() === ""} onPress={() => void save()}>{t("common.save")}</Button>
      </Actions>
    </FieldBlock>
  )
}
