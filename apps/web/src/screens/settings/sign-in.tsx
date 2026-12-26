// The window that signs a provider's account in, the same for every provider and in the first run: the official CLI
// starts its sign-in and this shows what the CLI waits for (a code to type on its page, a code its page gives, or only
// the browser). It closes by itself once the account is in; closing it earlier leaves the sign-in waiting to be resumed.
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, Field, Note, Spinner, cx } from "@zorel/ui"
import { Check, Copy, ExternalLink } from "@zorel/icons"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { errorBody } from "../../state/error-body"
import { engine } from "../../engine"
import { MONO, logFailure } from "./parts"
import { deviceCode, type LoginStart } from "./provider-data"
import { isWebLink, shell } from "./shell"
import { m } from "./sign-in-messages"
import type { Account } from "./types"

/** A code the page refused leaves the CLI waiting, without a word: after this long, say so. */
const NOT_YET_MS = 8000
const COPIED_MS = 1600

export type SigningAccount = Pick<Account, "id" | "loggedIn" | "loggingIn">

/** `account` is the live one: its end is read from it. `onChanged`: read the accounts again. */
export function SignInDialog({ name, account, onChanged, onClose }: { name: string; account: SigningAccount; onChanged: () => void; onClose: () => void }) {
  return (
    <Dialog title={m("title", { name })} isOpen onClose={onClose} closeLabel={t("common.close")}>
      <SignIn account={account} onChanged={onChanged} onClose={onClose} />
    </Dialog>
  )
}

export function SignIn({ account, onChanged, onClose }: { account: SigningAccount; onChanged: () => void; onClose: () => void }) {
  const [start, setStart] = useState<LoginStart | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { id, loggedIn, loggingIn } = account
  const before = useRef(loggedIn)
  const going = useRef(false)

  const begin = async () => {
    setStart(null)
    setError(null)
    try {
      const started = await engine.settings.signIn(id)
      setStart({ url: started.url, output: started.output ?? null })
    } catch (e) {
      const body = errorBody(e)
      const reason = body?._tag === "AccountLoginFailed" ? body.reason : null
      if (reason === "busy") setStart({ url: null, output: null }) // already open in the browser of this computer
      else if (reason === "cli_unavailable") setError(t("accounts.loginCliUnavailable"))
      else if (body?._tag === "NotFound") setError(t("accounts.loginNotFound"))
      else setError(t("accounts.loginFailed"))
    }
    onChanged()
  }
  const first = useRef(begin)
  useEffect(() => void first.current(), [])

  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    if (!start) return
    if (loggingIn) {
      going.current = true
      return
    }
    const ended = going.current
    going.current = false
    if (loggedIn && (ended || !before.current)) close.current()
    else if (ended) setError(m("ended"))
  }, [start, loggedIn, loggingIn])

  if (error !== null)
    return (
      <>
        <Note tone="danger">{error}</Note>
        <DialogActions>
          <Button variant="primary" onPress={() => void begin()}>{t("common.retry")}</Button>
        </DialogActions>
      </>
    )
  return (
    <>
      {start && <Steps start={start} id={id} onFailed={setError} />}
      <span role="status" className="flex items-center gap-2 text-small leading-small text-fg-muted">
        <Spinner label={t("common.loading")} />
        {m(start ? "waiting" : "preparing")}
      </span>
    </>
  )
}

function Steps({ start, id, onFailed }: { start: LoginStart; id: string; onFailed: (message: string) => void }) {
  const url = start.url && isWebLink(start.url) ? start.url : null
  const [opened, setOpened] = useState(false)
  if (start.output === null)
    return (
      <>
        <p className="m-0">{m("inBrowser")}</p>
        {url && <OpenPage url={url} opened onOpen={() => {}} />}
      </>
    )
  const device = deviceCode(start.output)
  const page = url && <OpenPage url={url} opened={opened} onOpen={() => setOpened(true)} />
  return (
    <>
      {url === null && <pre className={cx("m-0 rounded-block bg-code p-3 text-small whitespace-pre-wrap", MONO)}>{start.output}</pre>}
      <ol className="m-0 flex list-none flex-col gap-5 p-0">
        {device ? <Device code={device} page={page} /> : <Paste id={id} page={page} opened={opened} onFailed={onFailed} />}
      </ol>
    </>
  )
}

/** Copies, and says so for a moment. No clipboard (a server opened without https): the text on screen is still there to select. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = () => void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(logFailure("providers: copy"))
  return <Button variant="ghost" size="sm" onPress={copy}>{copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{copied ? t("common.copied") : label}</Button>
}

/** The provider's page: open it here, or take its link to another browser. */
function OpenPage({ url, opened, onOpen }: { url: string; opened: boolean; onOpen: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant={opened ? "secondary" : "primary"} size="sm" onPress={() => { onOpen(); shell.openExternal(url).catch(logFailure("providers: open sign-in")) }}><ExternalLink size={16} aria-hidden />{opened ? m("openAgain") : t("accounts.openLogin")}</Button>
      <CopyButton text={url} label={m("copyLink")} />
    </div>
  )
}

function Step({ n, text, children }: { n: number; text: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="inline-flex size-6 flex-none items-center justify-center rounded-full bg-control text-small tabular-nums" aria-hidden>{n}</span>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5"><p className="m-0 pt-0.5">{text}</p>{children}</div>
    </li>
  )
}

/** The CLI printed a code to type on its page. */
function Device({ code, page }: { code: string; page: ReactNode }) {
  return (
    <>
      <Step n={1} text={m("stepCopy")}>
        <div className="flex w-full items-center justify-between gap-3 rounded-block border border-border bg-field py-2 pr-2 pl-4">
          <code className={cx("text-title leading-title font-semibold tracking-[0.12em] select-all", MONO)}>{code}</code>
          <CopyButton text={code} label={t("common.copy")} />
        </div>
      </Step>
      <Step n={2} text={m("stepEnter")}>{page}</Step>
    </>
  )
}

/** The CLI waits for the code its page shows at the end. */
function Paste({ id, page, opened, onFailed }: { id: string; page: ReactNode; opened: boolean; onFailed: (message: string) => void }) {
  const [code, setCode] = useState("")
  const [state, setState] = useState<"typing" | "checking" | "notYet">("typing")
  useEffect(() => {
    if (state !== "checking") return
    const timer = setTimeout(() => setState("notYet"), NOT_YET_MS)
    return () => clearTimeout(timer)
  }, [state])
  const ready = code.trim() !== "" && state !== "checking"
  const send = async () => {
    if (!ready) return
    setState("checking")
    try {
      await engine.settings.sendLoginCode(id, code.trim())
    } catch (e) {
      console.error("providers: login code", e)
      onFailed(t("accounts.codeFailed"))
    }
  }
  return (
    <>
      <Step n={1} text={m("stepOpen")}>{page}</Step>
      <Step n={2} text={m("stepPaste")}>
        <form className="flex w-full items-start gap-2" onSubmit={(e) => { e.preventDefault(); void send() }}>
          <Field className="min-w-0 flex-1" label={t("accounts.codePlaceholder")} hideLabel autoComplete="off" value={code} onChange={(next) => { setCode(next); setState("typing") }} error={state === "notYet" ? m("notYet") : undefined} />
          <Button type="submit" variant={opened ? "primary" : "secondary"} isDisabled={!ready}>{state === "checking" ? m("checking") : t("accounts.connect")}</Button>
        </form>
      </Step>
    </>
  )
}
