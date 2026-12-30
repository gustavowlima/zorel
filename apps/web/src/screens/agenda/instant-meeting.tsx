import { t } from "@zorel/i18n"
import { ArrowUpRight, Check, Close, Copy } from "@zorel/icons"
import { Button, Dialog, DialogActions, Field, IconButton, Spinner } from "@zorel/ui"
import { useEffect, useRef, useState } from "react"
import { engine } from "../../engine"
import { refusalMessage } from "./api"
import { openExternal } from "./external"
import { useGoogleConnect } from "./google"
import { m } from "./messages"

type Conference = Awaited<ReturnType<typeof engine.agenda.startMeetingNow>>

export function InstantMeeting({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [requestId] = useState(() => crypto.randomUUID().replaceAll("-", ""))
  const [result, setResult] = useState<Conference | null>(null)
  const [busy, setBusy] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const creation = useRef<Promise<Conference> | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [retry, setRetry] = useState(0)
  const [noCalendar, setNoCalendar] = useState(false)
  const id = result?.item.id
  const awaitingLink = result?.status === "pending"

  useEffect(() => {
    if (!id || !awaitingLink) return
    let open = true
    let attempts = 0
    let timer: ReturnType<typeof setTimeout>
    const load = async () => {
      try {
        const updated = await engine.agenda.meetingConference(id)
        if (!open) return
        setResult(updated)
        if (updated.status !== "pending") {
          onCreated()
          return
        }
      } catch {
        if (!open) return
      }
      attempts++
      if (attempts < 10) timer = setTimeout(load, 2000)
      else setErrorMessage(m("meetStillPending"))
    }
    timer = setTimeout(load, retry ? 0 : 1000)
    return () => {
      open = false
      clearTimeout(timer)
    }
  }, [awaitingLink, id, onCreated, retry])

  useEffect(() => {
    let open = true
    creation.current ??= engine.agenda.startMeetingNow({ title: m("instantTitle"), requestId })
    void creation.current.then((meeting) => {
      if (!open) return
      setResult(meeting)
      onCreated()
    }).catch(async (error: unknown) => {
      // with no calendar there is nothing to retry: the way out is to connect one
      const account = await engine.agenda.google().catch(() => null)
      if (!open) return
      setNoCalendar(account?.connected === false)
      setErrorMessage(refusalMessage(error) ?? m("instantFailed"))
    }).finally(() => {
      if (open) setBusy(false)
    })
    return () => { open = false }
  }, [attempt, onCreated, requestId])

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const copyLink = async (link: string) => {
    setErrorMessage(null)
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      setCopied(false)
      setErrorMessage(m("copyLinkFailed"))
    }
  }

  const again = () => {
    creation.current = null
    setBusy(true)
    setNoCalendar(false)
    setErrorMessage(null)
    setAttempt((n) => n + 1)
  }
  const google = useGoogleConnect(again)
  const signIn = google.state.kind === "ready" ? google.state.open : undefined

  const link = result?.status === "ready" ? result.item.link : undefined
  const close = () => { if (!busy) onClose() }
  return (
    <Dialog isOpen title={m(result ? "instantCreated" : "startNow")} onClose={close}
      header={(title) => (
        <div className="flex items-start justify-between gap-3">
          {title}
          <IconButton icon={Close} label={t("common.close")} onPress={close} isDisabled={busy} />
        </div>
      )}>
      {result ? (
        <div className="grid gap-3">
          {link ? (
            <>
              <Field label={m("meetLink")} value={link} isReadOnly />
              <DialogActions>
                <Button aria-label={t(copied ? "common.copied" : "common.copy")} onPress={() => void copyLink(link)}>
                  {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                  <span className="grid" aria-hidden>
                    <span className={copied ? "invisible col-start-1 row-start-1" : "col-start-1 row-start-1"}>{t("common.copy")}</span>
                    <span className={copied ? "col-start-1 row-start-1" : "invisible col-start-1 row-start-1"}>{t("common.copied")}</span>
                  </span>
                </Button>
                <Button variant="primary" onPress={() => void openExternal(link)}><ArrowUpRight size={16} aria-hidden />{m("openMeet")}</Button>
              </DialogActions>
              <span className="sr-only" role="status">{copied && t("common.copied")}</span>
            </>
          ) : awaitingLink && !errorMessage ? (
            <p className="m-0 flex items-center gap-2 text-small text-fg-muted"><Spinner label={m("meetPending")} />{m("meetPending")}</p>
          ) : !awaitingLink && (
            <p className="m-0 text-small text-fg-muted" role="status">{m("meetLinkFailed")}</p>
          )}
          {awaitingLink && errorMessage && <Button className="justify-self-start" onPress={() => {
            setErrorMessage(null)
            setRetry((n) => n + 1)
          }}>{m("checkMeetLink")}</Button>}
          {errorMessage && <p className="m-0 text-small text-fg-muted" role="status">{errorMessage}</p>}
        </div>
      ) : (
        <div className="grid gap-3">
          {noCalendar ? (
            <>
              <p className="m-0 text-small text-fg-muted" role="status">{google.state.kind === "failed" ? google.state.message : google.busy ? m("waitingGoogle") : m("instantNoCalendar")}</p>
              <DialogActions>
                <Button variant="primary" isDisabled={google.busy && !signIn} onPress={signIn ?? (() => void google.start())}>{signIn ? m("googleOpenBrowser") : t("agenda.connect")}</Button>
              </DialogActions>
            </>
          ) : errorMessage ? (
            <>
              <p className="m-0 text-small text-danger" role="alert">{errorMessage}</p>
              <DialogActions>
                <Button variant="primary" onPress={again}>{t("common.retry")}</Button>
              </DialogActions>
            </>
          ) : <p className="m-0 flex items-center gap-2 text-small text-fg-muted" role="status"><Spinner className="shrink-0" label={m("creatingInstant")} />{m("creatingInstant")}</p>}
        </div>
      )}
      {google.dialog}
    </Dialog>
  )
}
