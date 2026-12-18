// Spec 032: Zorel's own Google Calendar sign-in, for the Agenda's "Connect your calendar" and Settings' "Your accounts". The app comes with
// Zorel's Google OAuth client; a server uses its admin's. With none, Connect signs in through Zorel Cloud (a line on the screen says so);
// the setup dialog (Client ID, masked secret, the redirect URI to register with Copy, the guide) is for a person who opted out of it,
// and stays in Settings for anyone who wants their own client. The browser opens Google; the browser opens Google and the engine is asked
// every 2 s (up to 5 min) until the account is connected.
import { t } from "@zorel/i18n"
import { Button, Dialog, Field } from "@zorel/ui"
import { Copy, ExternalLink } from "@zorel/icons"
import { useCallback, useEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import { refusalMessage } from "./api"
import { GOOGLE_GUIDE_URL, openExternal } from "./external"
import { m } from "./messages"
import type { GoogleClientInfo } from "./types"

/** How often the engine is asked whether the account is connected, and for how long (2 s, up to 5 min); a test shortens it. */
export const poll = { ms: 2000, tries: 150 }

type GoogleState = { kind: "idle" } | { kind: "waiting" } | { kind: "failed"; message: string }

/** Connect: the setup dialog when no client is configured, else Google in the browser, then a look until connected. */
export function useGoogleConnect(onConnected: () => void) {
  const [state, setState] = useState<GoogleState>({ kind: "idle" })
  const [setup, setSetup] = useState<GoogleClientInfo | null>(null)
  const [cloud, setCloud] = useState(false) // the sign-in goes through Zorel Cloud: the person is told so before and while Google is open
  const alive = useRef(true)
  const done = useRef(onConnected)
  done.current = onConnected
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  const signIn = useCallback(async () => {
    try {
      const { authorizeUrl } = await engine.agenda.googleConnect()
      await openExternal(authorizeUrl)
      setState({ kind: "waiting" })
      for (let i = 0; i < poll.tries && alive.current; i++) {
        await new Promise((resolve) => setTimeout(resolve, poll.ms))
        if (!alive.current) return
        const account = await engine.agenda.google().catch(() => null)
        if (account?.connected) {
          setState({ kind: "idle" })
          setCloud(false)
          return done.current()
        }
      }
      if (alive.current) setState({ kind: "idle" }), setCloud(false)
    } catch (error) {
      console.error("google connect:", error)
      if (alive.current) setCloud(false)
      if (alive.current) setState({ kind: "failed", message: refusalMessage(error) ?? m("connectFailed") })
    }
  }, [])

  const start = useCallback(async () => {
    setState({ kind: "idle" })
    setCloud(false)
    try {
      const info = await engine.agenda.googleClient()
      if (!info.configured) return setSetup(info)
      setCloud(info.cloud)
    } catch (error) {
      console.error("google client:", error) // the engine may still know a client: try the sign-in
    }
    await signIn()
  }, [signIn])

  const dialog = setup && <GoogleClientDialog info={setup} onClose={() => setSetup(null)} onSaved={() => (setSetup(null), void signIn())} />
  return { state, start, dialog, notice: cloud ? t("google.viaCloud") : null }
}

interface GoogleClientDialogProps {
  info: GoogleClientInfo
  onClose: () => void
  /** The client was saved or removed. */
  onSaved: () => void
}

/** The Google client: Client ID, Client secret (masked), the redirect URI with Copy, the guide; Save and Remove when one is stored. */
export function GoogleClientDialog({ info, onClose, onSaved }: GoogleClientDialogProps) {
  const [clientId, setClientId] = useState(info.clientId !== null && !info.fromEnv && !info.cloud ? info.clientId : "")
  const [secret, setSecret] = useState("")
  const [error, setError] = useState<string | null>(null)
  const stored = info.configured && !info.fromEnv && !info.cloud

  // A team server's member can't set the team's client: they are told to ask an admin.
  if (!info.canEdit) {
    return (
      <Dialog title={t("google.setupTitle")} isOpen onClose={onClose}>
        <p className="zr-dialog-body">{t("google.askAdmin")}</p>
        <div className="zr-dialog-actions">
          <Button variant="primary" onPress={onClose}>
            {t("common.close")}
          </Button>
        </div>
      </Dialog>
    )
  }

  const save = () => {
    const id = clientId.trim()
    if (id === "") return
    engine.agenda
      .setGoogleClient(id, secret.trim() || undefined)
      .then(onSaved)
      .catch((e) => {
        console.error("google client save:", e)
        setError(t("google.saveFailed"))
      })
  }
  const remove = () => {
    engine.agenda
      .clearGoogleClient()
      .then(onSaved)
      .catch((e) => {
        console.error("google client remove:", e)
        setError(t("google.saveFailed"))
      })
  }

  return (
    <Dialog title={t("google.setupTitle")} isOpen onClose={onClose}>
      <p className="zr-dialog-body">{t(info.cloud ? "google.setupLedeCloud" : info.fromEnv ? "google.setupLedeOwn" : info.team ? "google.setupLedeTeam" : "google.setupLede")}</p>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        <Field label={t("google.clientId")} value={clientId} onChange={setClientId} autoFocus />
        <Field label={t("google.clientSecret")} type="password" value={secret} onChange={setSecret} autoComplete="off" />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="zr-field-label">{t("google.redirect")}</span>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate text-small">{info.redirectUri}</code>
            <Button variant="ghost" size="sm" onPress={() => void navigator.clipboard?.writeText(info.redirectUri)}>
              <Copy size={16} aria-hidden />
              {t("common.copy")}
            </Button>
          </div>
        </div>
        <div>
          <Button variant="ghost" size="sm" onPress={() => void openExternal(GOOGLE_GUIDE_URL)}>
            <ExternalLink size={16} aria-hidden />
            {t("google.guide")}
          </Button>
        </div>
        {error && (
          <p className="m-0 text-small text-danger" role="alert">
            {error}
          </p>
        )}
        <div className="zr-dialog-actions">
          {stored && (
            <Button variant="ghost" onPress={remove}>
              {t("common.remove")}
            </Button>
          )}
          <Button type="submit" variant="primary">
            {t("common.save")}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
