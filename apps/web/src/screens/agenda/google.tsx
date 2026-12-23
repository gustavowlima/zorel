import { t } from "@zorel/i18n"
import { Button, Dialog, Field } from "@zorel/ui"
import { Copy, ExternalLink } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import { Toast } from "../toast"
import { refusalMessage } from "./api"
import { GOOGLE_GUIDE_URL, openExternal, reserveGoogleLogin } from "./external"
import { m } from "./messages"
import type { GoogleClientInfo } from "./types"

/** Check the account and browser tab every 2 s, for up to 5 min. */
export const poll = { ms: 2000, tries: 150 }

type GoogleState =
  | { kind: "idle" | "opening" | "waiting" | "connected" }
  | { kind: "ready"; open: () => void }
  | { kind: "failed"; message: string }
  | { kind: "limited"; client?: GoogleClientInfo }

type Attempt = { tab: Window | null | undefined; opened: boolean }

/** `scope`: what else to ask for, beyond the calendar. */
export function useGoogleConnect(onConnected: () => void, scope?: "drive") {
  const [state, setState] = useState<GoogleState>({ kind: "idle" })
  const [setup, setSetup] = useState<{ info: GoogleClientInfo; reconnect: boolean } | null>(null)
  const attempt = useRef<Attempt | null>(null)
  const done = useRef(onConnected)
  done.current = onConnected

  useEffect(() => () => {
    if (!attempt.current?.opened) attempt.current?.tab?.close()
    attempt.current = null
  }, [])

  useEffect(() => {
    if (state.kind !== "connected") return
    const timer = setTimeout(() => setState({ kind: "idle" }), 4500)
    return () => clearTimeout(timer)
  }, [state.kind])

  const reset = () => {
    attempt.current?.tab?.close()
    attempt.current = null
    setState({ kind: "idle" })
  }

  const fail = (run: Attempt, error: unknown) => {
    if (attempt.current !== run) return
    reset()
    console.error("google connect:", error)
    setState({ kind: "failed", message: refusalMessage(error) ?? m("connectFailed") })
  }

  const signIn = async (run: Attempt, reconnect: boolean, client?: GoogleClientInfo) => {
    try {
      const previous = reconnect ? await engine.agenda.google().catch(() => null) : null
      if (attempt.current !== run) return
      const { authorizeUrl, limited } = await engine.agenda.googleConnect(scope)
      if (attempt.current !== run) return
      if (reconnect && limited) {
        reset()
        setState({ kind: "limited", client })
        return
      }

      const url = new URL(authorizeUrl)
      if (url.origin !== "https://accounts.google.com") throw new Error("Unexpected Google sign-in address")
      const watch = async () => {
        if (attempt.current !== run) return
        try {
          if (run.tab?.closed) return reset()
          if (run.tab) run.tab.location.replace(url.href)
          else await openExternal(url.href)
          run.opened = true
          if (attempt.current !== run) return
          setState({ kind: "waiting" })
          for (let i = 0; i < poll.tries; i++) {
            await new Promise((resolve) => setTimeout(resolve, poll.ms))
            if (attempt.current !== run) return
            const account = await engine.agenda.google().catch(() => null)
            if (attempt.current !== run) return
            if (account?.connected && (!previous?.connected || (account.connectionId && account.connectionId !== previous.connectionId))) {
              attempt.current = null
              setState({ kind: scope ? "idle" : "connected" }) // with a scope, the caller goes on and says so itself
              return done.current()
            }
            if (run.tab?.closed) return reset()
          }
          reset()
          setState({ kind: "failed", message: m("googleSignInTimeout") })
        } catch (error) {
          fail(run, error)
        }
      }

      if (run.tab === null) {
        setState({
          kind: "ready",
          open: () => {
            if (attempt.current !== run) return
            run.tab = reserveGoogleLogin()
            if (run.tab !== null) void watch()
          }
        })
      } else {
        await watch()
      }
    } catch (error) {
      fail(run, error)
    }
  }

  const begin = (tab = reserveGoogleLogin()) => {
    const run = { tab, opened: false }
    attempt.current = run
    setState({ kind: "opening" })
    return run
  }

  const start = async (reconnect = false, tab?: Window | null) => {
    if (attempt.current) return
    const run = begin(tab)
    let info: GoogleClientInfo | undefined
    try {
      info = await engine.agenda.googleClient()
    } catch (error) {
      console.error("google client:", error)
    }
    if (attempt.current !== run) return
    if (info && !info.configured) {
      reset()
      return setSetup({ info, reconnect })
    }
    await signIn(run, reconnect, info)
  }

  const client = state.kind === "limited" ? state.client : undefined
  const configureClient = client?.cloud && client.canEdit ? () => setSetup({ info: client, reconnect: true }) : undefined
  const dialog = setup && (
    <GoogleClientDialog info={setup.info} onClose={() => setSetup(null)} onSaved={() => {
      setSetup(null)
      void signIn(begin(), setup.reconnect)
    }} />
  )
  const busy = state.kind === "opening" || state.kind === "ready" || state.kind === "waiting"
  return { state, busy, start, configureClient, dialog, feedback: <GoogleConnectionToast state={state} onClose={reset} /> }
}

function GoogleConnectionToast({ state, onClose }: { state: GoogleState; onClose: () => void }) {
  if (state.kind === "idle" || state.kind === "limited") return null
  const pending = state.kind === "opening" || state.kind === "waiting" || state.kind === "ready"
  const message = state.kind === "failed" ? state.message
    : state.kind === "connected" ? m("googleConnected")
    : state.kind === "opening" ? m("googleOpening")
    : state.kind === "ready" ? m("googleOpenLogin")
    : m("waitingGoogle")
  return (
    <Toast className="fixed inset-x-0 bottom-6 mx-auto w-max max-w-[calc(100%-2rem)] flex-wrap gap-2 py-2 pr-2 pl-4 text-small" role={state.kind === "failed" ? "alert" : "status"}>
      <span>{message}</span>
      {state.kind === "ready" && <Button size="xs" onPress={state.open}>{m("googleOpenBrowser")}</Button>}
      <Button variant="ghost" size="xs" onPress={onClose}>{t(pending ? "common.cancel" : "common.close")}</Button>
    </Toast>
  )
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
